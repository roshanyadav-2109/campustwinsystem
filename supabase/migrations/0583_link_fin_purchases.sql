-- 0583 Money links into Finance, part 4 (LINK-C): ops_finance_purchases.
-- Operations store purchases and library fines -> Finance.
--   Source (Operations): triggers emit purchase.approved / purchase.received / purchase.cancelled (status changes of
--     ops.inventory_purchase_request) and library.fine_paid (a library fine collected, not waived).
--   Read functions (Operations owns them): ops.link_purchase_info, ops.link_fine_info, ops.link_purchase_keys, ops.link_purchase_backfill.
--   Target (Finance): fin.link_purchase makes a vendor bill (party = the request's vendor, one item on the expense ledger mapped for the
--     item's category, GST split out when the category is mapped to a rate) from the request's estimated cost (in proportion to the
--     quantity received). Settings: bills "post" (default) or "draft" (left for an accountant to check against the vendor's invoice);
--     post_on "received" (default) or "approved". A cancelled or rejected request reverses its bill.
--     fin.link_library_fine posts Dr cash (or the mapped ledger) / Cr library fine income (default 4130).
--   fin._link_acct falls back from optional-setup ledgers (4130, 4120, 4110 -> 4900; 5920 -> 5290) when the books lack them.
--   fin.link_post gains a "draft" option (the link's settings ask for a draft): the voucher is made but not posted, shown as held.
-- Idempotent. Needs 0580-0582.
begin;

create or replace function fin.link_post(p_event core.link_event, p_org uuid, p_link text, p_source_kind text, p_source_id text,
                                         p_part text, p_measure text, p_signed numeric, p_doc jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  x core.link_fin_voucher; v_id bigint; v_kind text := p_doc ->> 'kind'; v_date date := (p_doc ->> 'date')::date;
  v_ref text; v_res text; v_need text; v_state text; v_note text; v_st text; lk date; v_name text;
begin
  select * into x from core.link_fin_voucher
   where org_id = p_org and link_key = p_link and source_kind = p_source_kind and source_id = p_source_id and part = p_part;
  if found then
    if exists (select 1 from fin.voucher v where v.id = x.voucher_id and v.org_id = p_org) then
      return jsonb_build_object('voucher', x.voucher_id, 'state', x.state, 'again', true);
    end if;
    delete from core.link_fin_voucher where id = x.id;
  end if;
  if v_kind not in ('journal', 'sales_invoice', 'purchase_bill', 'credit_note', 'debit_note', 'receipt', 'payment') then
    raise exception 'link_post: unknown voucher kind %', v_kind;
  end if;
  if v_date is null then raise exception 'link_post: no date'; end if;
  select o.name into v_name from core.organisation o where o.id = p_org;

  -- read-only books (trial or plan ended) and closed periods are refused with a reason the console and Finance both show
  if not fin.writable(p_org) then
    raise exception 'The Finance books "%" are read-only (trial or plan ended). Nothing was posted; press Retry once the plan is active.', v_name;
  end if;
  if not exists (select 1 from fin.settings s where s.org_id = p_org) then
    raise exception 'The Finance books "%" are not set up yet. Finish Finance setup, then press Retry.', v_name;
  end if;
  select books_locked_until into lk from fin.settings where org_id = p_org;
  if lk is not null and v_date <= lk then
    raise exception 'The Finance books "%" are locked up to %, so this % dated % was not posted. Unlock the period in Finance (or post it by hand), then press Retry.',
      v_name, to_char(lk, 'DD Mon YYYY'), replace(v_kind, '_', ' '), to_char(v_date, 'DD Mon YYYY');
  end if;
  select status into v_st from fin.period where org_id = p_org and month = date_trunc('month', v_date)::date;
  if v_st is not null and v_st <> 'open' then
    raise exception 'The period % is % in the Finance books "%", so this % was not posted. Reopen the period in Finance, then press Retry.',
      to_char(v_date, 'Mon YYYY'), v_st, v_name, replace(v_kind, '_', ' ');
  end if;

  v_ref := left(p_link || ':' || p_source_kind || ':' || p_source_id || ':' || p_part, 120);
  insert into fin.voucher (org_id, kind, date, due_date, party_id, cash_account_id, amount, reference, narration, source_product, source_ref, cost_centre_id)
  values (p_org, v_kind, v_date, nullif(p_doc ->> 'due_date', '')::date, nullif(p_doc ->> 'party_id', '')::bigint,
          nullif(p_doc ->> 'cash_account_id', '')::bigint, nullif(p_doc ->> 'amount', '')::numeric,
          left(nullif(btrim(p_doc ->> 'reference'), ''), 80), left(nullif(btrim(p_doc ->> 'narration'), ''), 500),
          p_event.source_product, v_ref, nullif(p_doc ->> 'cost_centre_id', '')::bigint)
  returning id into v_id;
  if v_kind = 'journal' then
    insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit, memo, cost_centre_id)
    select p_org, v_id, (row_number() over (order by o))::smallint, (l ->> 'account_id')::bigint, nullif(l ->> 'party_id', '')::bigint,
           round(coalesce((l ->> 'debit')::numeric, 0), 2), round(coalesce((l ->> 'credit')::numeric, 0), 2),
           left(nullif(btrim(l ->> 'memo'), ''), 200), nullif(l ->> 'cost_centre_id', '')::bigint
      from jsonb_array_elements(coalesce(p_doc -> 'lines', '[]')) with ordinality t(l, o)
     where round(coalesce((l ->> 'debit')::numeric, 0), 2) > 0 or round(coalesce((l ->> 'credit')::numeric, 0), 2) > 0;
  elsif v_kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then
    insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate, cost_centre_id)
    select p_org, v_id, (row_number() over (order by o))::smallint, left(coalesce(nullif(btrim(i ->> 'description'), ''), 'Item'), 300),
           (i ->> 'account_id')::bigint, coalesce((i ->> 'qty')::numeric, 1), round((i ->> 'rate')::numeric, 2),
           coalesce((i ->> 'tax_rate')::numeric, 0), nullif(i ->> 'cost_centre_id', '')::bigint
      from jsonb_array_elements(coalesce(p_doc -> 'items', '[]')) with ordinality t(i, o)
     where round((i ->> 'rate')::numeric, 2) > 0;
  end if;
  if jsonb_typeof(p_doc -> 'allocations') = 'array' then
    insert into fin.allocation (org_id, voucher_id, against_id, amount)
    select p_org, v_id, (a ->> 'against_id')::bigint, round((a ->> 'amount')::numeric, 2)
      from jsonb_array_elements(p_doc -> 'allocations') a
     where round((a ->> 'amount')::numeric, 2) > 0
       and exists (select 1 from fin.voucher t where t.id = (a ->> 'against_id')::bigint and t.org_id = p_org and t.status = 'posted');
  end if;

  v_need := fin._link_needs_approval(v_id);
  if coalesce((p_doc ->> 'draft')::boolean, false) then
    -- the link's settings ask for a draft (purchase bills checked against the vendor's own invoice before posting)
    v_state := 'held';
    v_note := left(coalesce(p_doc ->> 'draft_note', 'Left as a draft to check before posting.'), 300);
  elsif v_need is not null then
    v_state := 'waiting_approval';
    v_note := 'Over the ' || v_need || ' approval limit: a Finance accountant posts this draft and an approver checks it.';
  else
    perform set_config('fin.system', '1', true);
    v_res := fin.post_voucher(v_id);
    perform set_config('fin.system', '', true);
    if exists (select 1 from fin.voucher where id = v_id and status = 'posted') then
      v_state := 'posted';
    else
      v_state := 'held';
      v_note := left(coalesce(v_res, 'Not posted'), 300);
    end if;
  end if;
  insert into core.link_fin_voucher (account_id, org_id, link_key, source_product, source_kind, source_id, part, school_id, event_id,
                                     voucher_id, kind, measure, amount, doc_date, state, note)
  values (p_event.account_id, p_org, p_link, p_event.source_product, p_source_kind, p_source_id, p_part, p_event.school_id, p_event.id,
          v_id, v_kind, coalesce(p_measure, 'amount'), coalesce(p_signed, 0), v_date, v_state, v_note);
  return jsonb_build_object('voucher', v_id, 'state', v_state, 'number', (select number from fin.voucher where id = v_id));
end $$;

-- Default ledgers that come with optional Finance setups (fees, tax) fall back to the standard chart when the books lack them.
create or replace function fin._link_acct(p_org uuid, p_link text, p_key text, p_default_code text, p_label text) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v bigint;
begin
  select m.account_id into v from fin.link_map m join fin.account a on a.id = m.account_id and a.org_id = p_org and a.active and not a.is_group
   where m.org_id = p_org and m.link_key = p_link and m.source_key = p_key;
  if v is null and p_default_code is not null then
    select a.id into v from fin.account a
     where a.org_id = p_org and a.active and not a.is_group
       and a.code in (p_default_code, case p_default_code when '4130' then '4900' when '4120' then '4900' when '4110' then '4900'
                                                          when '5920' then '5290' when '1150' then '5290' end)
     order by (a.code = p_default_code) desc limit 1;
  end if;
  if v is null then
    raise exception 'No ledger for "%" in these Finance books. Map it in Finance > Settings > Linked postings, then press Retry.', coalesce(p_label, p_key);
  end if;
  return v;
end $$;
revoke all on function fin._link_acct(uuid, text, text, text, text) from public, anon, authenticated, service_role;

revoke all on function fin.link_post(core.link_event, uuid, text, text, text, text, text, numeric, jsonb) from public, anon, authenticated, service_role;

select core.link_register('ops_finance_purchases', 'ops', 'finance', 'Store purchases and library fines into Finance',
  'Purchase requests received at an Operations store become vendor bills (payables) in Finance; library fines collected become income. Settings: bills "post" (default) or "draft" (an accountant checks each against the vendor invoice); post_on "received" (default) or "approved".',
  '{"bills": "post", "post_on": "received"}'::jsonb, 50::smallint);

-- ------------------------------------------------------------ Operations: read functions
create or replace function ops.link_purchase_info(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'school_id', r.school_id, 'status', r.status, 'item', r.item_name, 'qty', r.qty, 'unit', r.unit,
    'received_qty', r.received_qty, 'est_cost', r.est_cost, 'vendor', nullif(btrim(r.vendor), ''),
    'category', coalesce(nullif(btrim(i.category), ''), 'default'), 'store', u.name,
    'received_on', (r.received_at at time zone 'Asia/Kolkata')::date, 'decided_on', (r.decided_at at time zone 'Asia/Kolkata')::date)
  from ops.inventory_purchase_request r
  left join ops.inventory_item i on i.id = r.item_id
  left join ops.ops_unit u on u.id = r.store_unit_id
  where r.id = p_id
$$;

create or replace function ops.link_fine_info(p_issue bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'school_id', i.school_id, 'amount', i.fine_amount, 'paid', coalesce(i.fine_paid, false),
    'waived', coalesce(i.fine_waived, false), 'settled_on', (i.fine_settled_at at time zone 'Asia/Kolkata')::date,
    'who', coalesce(st.full_name || coalesce(' (' || st.admission_no || ')', ''), 'Staff loan ' || i.id), 'book', b.title)
  from ops.library_issue i
  left join public.student st on st.id = i.student_id
  left join ops.library_book b on b.id = i.book_id
  where i.id = p_issue
$$;

create or replace function ops.link_purchase_keys(p_schools bigint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(k order by k ->> 'group', k ->> 'label'), '[]'::jsonb) from (
    select distinct jsonb_build_object('key', 'purchase:' || btrim(i.category), 'label', btrim(i.category), 'group', 'Store purchases (expense ledger)', 'default', '5290', 'tax', true) k
      from ops.inventory_item i where i.school_id = any(p_schools) and nullif(btrim(i.category), '') is not null
    union all select jsonb_build_object('key', x.key, 'label', x.label, 'group', x.grp, 'default', x.code, 'tax', x.tax)
      from (values ('purchase:default', 'Any other store purchase', 'Store purchases (expense ledger)', '5290', true),
                   ('fine:income', 'Library fines (income)', 'Library fines', '4130', false),
                   ('fine:cash', 'Library fines received into', 'Library fines', '1110', false)) x(key, label, grp, code, tax)) z
$$;

-- ------------------------------------------------------------ Operations: emitting
create or replace function ops.link_fin_pr_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and core.link_on_school(new.school_id, 'ops_finance_purchases') then
    if new.status in ('approved', 'received') then
      perform core.emit_link_event_school(new.school_id, 'ops', 'purchase.' || new.status, jsonb_build_object('request_id', new.id), 'purchase.' || new.status || ':' || new.id);
    elsif new.status in ('cancelled', 'rejected') and old.status in ('approved', 'ordered', 'received') then
      perform core.emit_link_event_school(new.school_id, 'ops', 'purchase.cancelled', jsonb_build_object('request_id', new.id), 'purchase.cancelled:' || new.id);
    end if;
  end if;
  return null;
exception when others then
  raise warning 'ops.link_fin_pr_trg: %', sqlerrm;
  return null;
end $$;

create or replace function ops.link_fin_fine_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.fine_paid, false) and not coalesce(old.fine_paid, false) and not coalesce(new.fine_waived, false) and coalesce(new.fine_amount, 0) > 0
     and core.link_on_school(new.school_id, 'ops_finance_purchases') then
    perform core.emit_link_event_school(new.school_id, 'ops', 'library.fine_paid', jsonb_build_object('issue_id', new.id), 'library.fine_paid:' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'ops.link_fin_fine_trg: %', sqlerrm;
  return null;
end $$;

drop trigger if exists zz_link_fin on ops.inventory_purchase_request;
create trigger zz_link_fin after update of status on ops.inventory_purchase_request for each row execute function ops.link_fin_pr_trg();
drop trigger if exists zz_link_fin on ops.library_issue;
create trigger zz_link_fin after update of fine_paid on ops.library_issue for each row execute function ops.link_fin_fine_trg();

create or replace function ops.link_purchase_backfill(p_school bigint, p_from date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if not core.link_on_school(p_school, 'ops_finance_purchases') then return jsonb_build_object('off', true); end if;
  for r in select id, status from ops.inventory_purchase_request where school_id = p_school and status in ('approved', 'ordered', 'received')
              and coalesce(received_at, decided_at, created_at) >= p_from order by id limit 1000 loop
    perform core.emit_link_event_school(p_school, 'ops', case when r.status = 'received' then 'purchase.received' else 'purchase.approved' end,
              jsonb_build_object('request_id', r.id), case when r.status = 'received' then 'purchase.received:' else 'purchase.approved:' end || r.id);
    n := n + 1;
  end loop;
  for r in select id from ops.library_issue where school_id = p_school and fine_paid and not coalesce(fine_waived, false) and fine_amount > 0
              and fine_settled_at >= p_from order by id limit 1000 loop
    perform core.emit_link_event_school(p_school, 'ops', 'library.fine_paid', jsonb_build_object('issue_id', r.id), 'library.fine_paid:' || r.id);
    n := n + 1;
  end loop;
  return jsonb_build_object('sent', n);
end $$;

revoke all on function ops.link_purchase_info(bigint), ops.link_fine_info(bigint), ops.link_purchase_keys(bigint[]),
  ops.link_fin_pr_trg(), ops.link_fin_fine_trg(), ops.link_purchase_backfill(bigint, date) from public, anon, authenticated, service_role;

-- ------------------------------------------------------------ Finance: handlers
create or replace function fin.link_purchase(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_school bigint; v_org uuid; v_set jsonb; v_on text; v_amt numeric; v_qty numeric; v_party bigint; v_acct bigint; v_rate numeric;
        v_vendor text;
begin
  r := ops.link_purchase_info((p_event.payload ->> 'request_id')::bigint);
  if r is null then return jsonb_build_object('skipped', 'request not found'); end if;
  v_school := (r ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Purchase request is not in this institution'; end if;
  v_set := core.link_settings(p_event.account_id, 'ops_finance_purchases');
  v_on := coalesce(v_set ->> 'post_on', 'received');
  -- a bill is made once: at receipt (default) or at approval, whichever the institution chose
  if (p_event.kind = 'purchase.approved' and v_on <> 'approved') or (p_event.kind = 'purchase.received' and v_on = 'approved'
       and exists (select 1 from core.link_fin_voucher l where l.link_key = 'ops_finance_purchases' and l.source_kind = 'purchase' and l.source_id = r ->> 'id')) then
    return jsonb_build_object('skipped', 'bills are made when a purchase is ' || v_on);
  end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  if coalesce((r ->> 'est_cost')::numeric, 0) <= 0 then
    return jsonb_build_object('skipped', 'no cost on the request: enter the vendor bill in Finance by hand');
  end if;
  v_qty := case when p_event.kind = 'purchase.received' and v_on = 'received' then coalesce((r ->> 'received_qty')::numeric, (r ->> 'qty')::numeric) else (r ->> 'qty')::numeric end;
  v_amt := round((r ->> 'est_cost')::numeric * least(v_qty / nullif((r ->> 'qty')::numeric, 0), 1), 2);
  if v_amt <= 0 then return jsonb_build_object('skipped', 'nothing to bill'); end if;
  v_vendor := coalesce(r ->> 'vendor', 'Store purchases (vendor not named)');
  v_party := fin._link_party(p_event.account_id, v_org, 'vendor:' || lower(v_vendor), v_vendor, 'vendor');
  v_acct := fin._link_acct_chain(v_org, 'ops_finance_purchases', array['purchase:' || (r ->> 'category'), 'purchase:default'], '5290', 'Store purchases: ' || (r ->> 'category'));
  v_rate := coalesce((select m.tax_rate from fin.link_map m where m.org_id = v_org and m.link_key = 'ops_finance_purchases' and m.source_key = 'purchase:' || (r ->> 'category')),
                     fin._link_tax(v_org, 'ops_finance_purchases', 'purchase:default'));
  return fin.link_post(p_event, v_org, 'ops_finance_purchases', 'purchase', r ->> 'id', 'bill', 'bill', v_amt,
    jsonb_build_object('kind', 'purchase_bill', 'date', coalesce(case when v_on = 'received' then r ->> 'received_on' end, r ->> 'decided_on',
                                                                  to_char((p_event.created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')),
      'party_id', v_party, 'reference', left('Store purchase request ' || (r ->> 'id'), 80),
      'narration', left((r ->> 'item') || ', ' || v_qty || ' ' || (r ->> 'unit') || coalesce(' for ' || (r ->> 'store'), '') || ' (Operations purchase request ' || (r ->> 'id') || ', estimated cost)', 500),
      'items', jsonb_build_array(jsonb_build_object('description', left((r ->> 'item') || ' (' || v_qty || ' ' || (r ->> 'unit') || ')', 300), 'account_id', v_acct,
                                                    'rate', fin._link_taxable(v_amt, v_rate), 'tax_rate', v_rate,
                                                    'cost_centre_id', fin._link_cc(v_org, 'ops_finance_purchases', 'purchase:' || (r ->> 'category'), null))),
      'draft', coalesce(v_set ->> 'bills', 'post') = 'draft',
      'draft_note', 'Check the amount and GST against the vendor''s invoice, then post this bill.'));
end $$;

create or replace function fin.link_purchase_cancelled(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_school bigint; v_org uuid;
begin
  r := ops.link_purchase_info((p_event.payload ->> 'request_id')::bigint);
  if r is null then return jsonb_build_object('skipped', 'request not found'); end if;
  v_school := (r ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Purchase request is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  return fin.link_reverse(p_event, v_org, 'ops_finance_purchases', 'purchase', r ->> 'id', (p_event.created_at at time zone 'Asia/Kolkata')::date,
                          'purchase request ' || (r ->> 'status') || ' in Operations');
end $$;

create or replace function fin.link_library_fine(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_school bigint; v_org uuid; v_amt numeric;
begin
  r := ops.link_fine_info((p_event.payload ->> 'issue_id')::bigint);
  if r is null then return jsonb_build_object('skipped', 'loan not found'); end if;
  if not (r ->> 'paid')::boolean or (r ->> 'waived')::boolean then return jsonb_build_object('skipped', 'fine not collected'); end if;
  v_school := (r ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Library loan is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  v_amt := (r ->> 'amount')::numeric;
  return fin.link_post(p_event, v_org, 'ops_finance_purchases', 'library_fine', r ->> 'id', 'fine', 'fine', v_amt,
    jsonb_build_object('kind', 'journal', 'date', coalesce(r ->> 'settled_on', to_char((p_event.created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')),
      'reference', 'Library loan ' || (r ->> 'id'),
      'narration', left('Library fine from ' || (r ->> 'who') || coalesce(' for ' || (r ->> 'book'), ''), 500),
      'lines', jsonb_build_array(
        jsonb_build_object('account_id', fin._link_acct(v_org, 'ops_finance_purchases', 'fine:cash', '1110', 'Library fines received into'), 'debit', v_amt, 'memo', 'Library fine'),
        jsonb_build_object('account_id', fin._link_acct(v_org, 'ops_finance_purchases', 'fine:income', '4130', 'Library fines'), 'credit', v_amt, 'memo', 'Library fine'))));
end $$;

create or replace function fin._link_keys_ops_finance_purchases(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select ops.link_purchase_keys(fin._link_my_schools(p_org))
$$;

create or replace function fin.link_purchase_backfill(p_org uuid, p_from date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_out jsonb := '[]'::jsonb; sid bigint;
begin
  if not fin._link_manage(p_org) then raise exception 'Only the Finance head can bring in existing records'; end if;
  if p_from is null or p_from < fin.today() - 800 then raise exception 'Choose a start date within the last two years'; end if;
  if not core.link_on_org(p_org, 'ops_finance_purchases') then raise exception 'Switch the purchases link on first'; end if;
  foreach sid in array fin._link_my_schools(p_org) loop
    v_out := v_out || jsonb_build_object('campus', sid, 'sent', ops.link_purchase_backfill(sid, p_from));
  end loop;
  return v_out;
end $$;

revoke all on function fin.link_purchase(core.link_event), fin.link_purchase_cancelled(core.link_event), fin.link_library_fine(core.link_event),
  fin._link_keys_ops_finance_purchases(uuid) from public, anon, authenticated, service_role;
revoke all on function fin.link_purchase_backfill(uuid, date) from public, anon;
grant execute on function fin.link_purchase_backfill(uuid, date) to authenticated;

select core.link_register_handler('purchase.approved', 'ops_finance_purchases', 'finance', 'fin.link_purchase');
select core.link_register_handler('purchase.received', 'ops_finance_purchases', 'finance', 'fin.link_purchase');
select core.link_register_handler('purchase.cancelled', 'ops_finance_purchases', 'finance', 'fin.link_purchase_cancelled');
select core.link_register_handler('library.fine_paid', 'ops_finance_purchases', 'finance', 'fin.link_library_fine');

commit;
notify pgrst, 'reload schema';
