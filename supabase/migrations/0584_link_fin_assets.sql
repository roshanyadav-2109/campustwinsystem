-- 0584 Money links into Finance, part 5 (LINK-C): ops_finance_assets.
-- Operations assets <-> Finance fixed assets, and repair costs into Finance.
--   Operations keeps location, AMC and repairs; Finance keeps cost and depreciation. They are tied by core.link_fin_asset
--   (Operations asset id <-> Finance asset id, per set of books).
--   Source (Operations): triggers emit
--     asset.added       a new Operations asset (or one whose purchase value is first filled in)      key asset.added:<id>
--     workorder.done    a work order finished with a vendor cost (and labour, if chosen)              key workorder.done:<id>:<vendor>:<labour>
--     workorder.reopened a finished work order moved back: its expense is reversed                    key workorder.reopened:<id>:<n>
--   Read functions (Operations owns them): ops.link_asset_info, ops.link_workorder_info, ops.link_asset_list.
--   Target (Finance): fin.link_asset_added proposes a Finance asset (an "asset draft" in Finance > Settings > Linked postings) or,
--     when the books already hold one asset with the same tag or serial number, links it. A Finance accountant adds a proposal to
--     the register (fin.link_asset_accept: chooses the class; Finance's own asset rules and audit apply), links it to an existing
--     Finance asset (fin.link_asset_attach) or dismisses it.
--     fin.link_workorder_done posts the repair: Dr repairs and maintenance (default 5220, cost centre if mapped) / Cr the vendor
--     (payable, party = the work order's vendor). Labour is in-house pay already in payroll, so it is not posted unless the
--     link's settings say labour "post" and a ledger is mapped for it.
--   Operations sees Finance's part through public.ops_asset_finance(asset): Finance tag, cost, depreciation to date.
-- Idempotent. Needs 0580-0583.
begin;

select core.link_register('ops_finance_assets', 'ops', 'finance', 'Assets and repairs with Finance',
  'Operations assets (location, AMC, repairs) are linked to Finance fixed assets (cost, depreciation). New Operations assets appear in Finance as asset drafts; finished work orders post their repair cost as an expense. Setting: labour "skip" (default) or "post".',
  '{"labour": "skip"}'::jsonb, 60::smallint);

-- ------------------------------------------------------------ Operations: read functions
create or replace function ops.link_asset_info(p_asset bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'school_id', a.school_id, 'code', a.code, 'name', a.name, 'category', a.category,
    'serial_no', nullif(btrim(a.serial_no), ''), 'purchase_date', a.purchase_date, 'purchase_value', a.purchase_value,
    'supplier', a.supplier, 'invoice_no', a.invoice_no, 'status', a.status, 'location', u.name,
    'amc_vendor', a.amc_vendor, 'amc_to', a.amc_to, 'warranty_to', a.warranty_to)
  from ops.asset a left join ops.ops_unit u on u.id = a.unit_id
  where a.id = p_asset
$$;

create or replace function ops.link_workorder_info(p_wo bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', w.id, 'school_id', w.school_id, 'title', w.title, 'status', w.status, 'category', coalesce(nullif(btrim(w.category), ''), 'default'),
    'vendor', nullif(btrim(w.vendor), ''), 'vendor_cost', coalesce(w.vendor_cost, 0), 'labour_cost', coalesce(w.labour_cost, 0),
    'finished_on', (w.finished_at at time zone 'Asia/Kolkata')::date, 'asset_id', w.asset_id, 'asset', a.code || ' ' || a.name, 'unit', u.name)
  from ops.work_order w left join ops.asset a on a.id = w.asset_id left join ops.ops_unit u on u.id = w.unit_id
  where w.id = p_wo
$$;

-- Several assets at once, for Finance's screen (location, status, AMC and repairs so far).
create or replace function ops.link_asset_list(p_ids bigint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(a.id::text, jsonb_build_object('code', a.code, 'name', a.name, 'status', a.status, 'location', u.name,
           'amc_to', a.amc_to, 'amc_vendor', a.amc_vendor, 'campus', s.name,
           'repairs', (select coalesce(sum(coalesce(w.vendor_cost, 0) + coalesce(w.labour_cost, 0)), 0) from ops.work_order w where w.asset_id = a.id and w.status = 'done'))), '{}'::jsonb)
  from ops.asset a left join ops.ops_unit u on u.id = a.unit_id left join public.school s on s.id = a.school_id
  where a.id = any(p_ids)
$$;

-- ------------------------------------------------------------ Operations: emitting
create or replace function ops.link_fin_asset_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' or (old.purchase_value is null and new.purchase_value is not null))
     and core.link_on_school(new.school_id, 'ops_finance_assets') then
    perform core.emit_link_event_school(new.school_id, 'ops', 'asset.added', jsonb_build_object('asset_id', new.id), 'asset.added:' || new.id || ':' || coalesce(new.purchase_value::text, '-'));
  end if;
  return null;
exception when others then
  raise warning 'ops.link_fin_asset_trg: %', sqlerrm;
  return null;
end $$;

create or replace function ops.link_fin_wo_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not core.link_on_school(new.school_id, 'ops_finance_assets') then return null; end if;
  if new.status = 'done' and (old.status is distinct from 'done' or old.vendor_cost is distinct from new.vendor_cost or old.labour_cost is distinct from new.labour_cost)
     and coalesce(new.vendor_cost, 0) + coalesce(new.labour_cost, 0) > 0 then
    perform core.emit_link_event_school(new.school_id, 'ops', 'workorder.done', jsonb_build_object('wo_id', new.id),
                                        'workorder.done:' || new.id || ':' || coalesce(new.vendor_cost, 0) || ':' || coalesce(new.labour_cost, 0));
  elsif old.status = 'done' and new.status <> 'done' then
    perform core.emit_link_event_school(new.school_id, 'ops', 'workorder.reopened', jsonb_build_object('wo_id', new.id),
                                        'workorder.reopened:' || new.id || ':' || extract(epoch from clock_timestamp())::bigint);
  end if;
  return null;
exception when others then
  raise warning 'ops.link_fin_wo_trg: %', sqlerrm;
  return null;
end $$;

drop trigger if exists zz_link_fin on ops.asset;
create trigger zz_link_fin after insert or update of purchase_value on ops.asset for each row execute function ops.link_fin_asset_trg();
drop trigger if exists zz_link_fin on ops.work_order;
create trigger zz_link_fin after update of status, vendor_cost, labour_cost on ops.work_order for each row execute function ops.link_fin_wo_trg();

create or replace function ops.link_asset_backfill(p_school bigint, p_from date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if not core.link_on_school(p_school, 'ops_finance_assets') then return jsonb_build_object('off', true); end if;
  for r in select id, purchase_value from ops.asset where school_id = p_school and status not in ('disposed', 'written_off', 'lost') order by id limit 1000 loop
    perform core.emit_link_event_school(p_school, 'ops', 'asset.added', jsonb_build_object('asset_id', r.id), 'asset.added:' || r.id || ':' || coalesce(r.purchase_value::text, '-'));
    n := n + 1;
  end loop;
  for r in select id, vendor_cost, labour_cost from ops.work_order where school_id = p_school and status = 'done' and finished_at >= p_from
              and coalesce(vendor_cost, 0) + coalesce(labour_cost, 0) > 0 order by id limit 1000 loop
    perform core.emit_link_event_school(p_school, 'ops', 'workorder.done', jsonb_build_object('wo_id', r.id),
                                        'workorder.done:' || r.id || ':' || coalesce(r.vendor_cost, 0) || ':' || coalesce(r.labour_cost, 0));
    n := n + 1;
  end loop;
  return jsonb_build_object('sent', n);
end $$;

revoke all on function ops.link_asset_info(bigint), ops.link_workorder_info(bigint), ops.link_asset_list(bigint[]), ops.link_fin_asset_trg(),
  ops.link_fin_wo_trg(), ops.link_asset_backfill(bigint, date) from public, anon, authenticated, service_role;

-- ------------------------------------------------------------ Finance: handlers
create or replace function fin.link_asset_added(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a jsonb; v_school bigint; v_org uuid; v_match bigint; v_n int; x core.link_fin_asset;
begin
  a := ops.link_asset_info((p_event.payload ->> 'asset_id')::bigint);
  if a is null then return jsonb_build_object('skipped', 'asset not found'); end if;
  v_school := (a ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Asset is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  select * into x from core.link_fin_asset where org_id = v_org and ops_asset_id = (a ->> 'id')::bigint;
  if found then
    if x.status = 'proposed' and x.proposed_cost is null and (a ->> 'purchase_value') is not null then
      update core.link_fin_asset set proposed_cost = (a ->> 'purchase_value')::numeric where id = x.id;
    end if;
    return jsonb_build_object('already', x.status);
  end if;
  -- the books already hold it: one asset with the same tag or serial number, not linked to another Operations asset
  select min(f.id), count(*) into v_match, v_n from fin.asset f
   where f.org_id = v_org and f.status = 'active'
     and (lower(f.tag) = lower(a ->> 'code') or (a ->> 'serial_no' is not null and lower(f.serial_no) = lower(a ->> 'serial_no')))
     and not exists (select 1 from core.link_fin_asset l where l.org_id = v_org and l.fin_asset_id = f.id);
  insert into core.link_fin_asset (account_id, org_id, school_id, ops_asset_id, fin_asset_id, status, proposed_cost, note)
  values (p_event.account_id, v_org, v_school, (a ->> 'id')::bigint, case when v_n = 1 then v_match end,
          case when v_n = 1 then 'linked' else 'proposed' end, (a ->> 'purchase_value')::numeric,
          case when v_n = 1 then 'Linked by matching tag or serial number' end);
  return jsonb_build_object('books', v_org, 'status', case when v_n = 1 then 'linked' else 'proposed' end, 'fin_asset', case when v_n = 1 then v_match end);
end $$;

create or replace function fin.link_workorder_done(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w jsonb; v_school bigint; v_org uuid; v_set jsonb; v_vendor numeric; v_labour numeric; v_total numeric; v_party bigint; v_lines jsonb;
        v_cc bigint; v_part text; v_rev jsonb; v_exp bigint; v_tag text; v_vname text;
begin
  w := ops.link_workorder_info((p_event.payload ->> 'wo_id')::bigint);
  if w is null then return jsonb_build_object('skipped', 'work order not found'); end if;
  if w ->> 'status' <> 'done' then return jsonb_build_object('skipped', 'work order is ' || (w ->> 'status')); end if;
  v_school := (w ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Work order is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  v_set := core.link_settings(p_event.account_id, 'ops_finance_assets');
  v_vendor := (w ->> 'vendor_cost')::numeric;
  v_labour := case when coalesce(v_set ->> 'labour', 'skip') = 'post' then (w ->> 'labour_cost')::numeric else 0 end;
  v_total := v_vendor + v_labour;
  if v_total <= 0 then return jsonb_build_object('skipped', 'no vendor cost (in-house labour is already in payroll)'); end if;
  v_part := 'repair:' || v_vendor || ':' || v_labour;
  -- a changed cost: undo the earlier posting first
  if exists (select 1 from core.link_fin_voucher l where l.org_id = v_org and l.link_key = 'ops_finance_assets' and l.source_kind = 'work_order'
               and l.source_id = w ->> 'id' and l.part like 'repair:%' and l.part <> v_part) then
    v_rev := fin.link_reverse(p_event, v_org, 'ops_finance_assets', 'work_order', w ->> 'id', coalesce((w ->> 'finished_on')::date, fin.today()), 'work order cost changed');
  end if;
  v_exp := fin._link_acct_chain(v_org, 'ops_finance_assets', array['repair:' || (w ->> 'category'), 'repair:expense'], '5220', 'Repairs and maintenance');
  v_cc := coalesce(fin._link_cc(v_org, 'ops_finance_assets', 'repair:' || (w ->> 'category'), null), fin._link_cc(v_org, 'ops_finance_assets', 'repair:expense', w ->> 'unit'));
  select f.tag into v_tag from core.link_fin_asset l join fin.asset f on f.id = l.fin_asset_id
   where l.org_id = v_org and l.ops_asset_id = (w ->> 'asset_id')::bigint and l.status = 'linked';
  v_lines := jsonb_build_array(jsonb_build_object('account_id', v_exp, 'debit', v_total, 'cost_centre_id', v_cc,
                                                  'memo', left('Repair: ' || (w ->> 'title') || coalesce(' (asset ' || v_tag || ')', ''), 200)));
  if v_vendor > 0 then
    v_vname := coalesce(w ->> 'vendor', 'Repairs (vendor not named)');
    v_party := fin._link_party(p_event.account_id, v_org, 'vendor:' || lower(v_vname), v_vname, 'vendor');
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', (select s.payable_account from fin.settings s where s.org_id = v_org),
                                                               'party_id', v_party, 'credit', v_vendor, 'memo', 'Repair by ' || v_vname));
  end if;
  if v_labour > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', fin._link_acct(v_org, 'ops_finance_assets', 'repair:labour', null, 'In-house repair labour'),
                                                               'credit', v_labour, 'memo', 'In-house labour'));
  end if;
  return fin.link_post(p_event, v_org, 'ops_finance_assets', 'work_order', w ->> 'id', v_part, 'repair', v_total,
    jsonb_build_object('kind', 'journal', 'date', coalesce(w ->> 'finished_on', to_char(fin.today(), 'YYYY-MM-DD')),
      'reference', 'Work order ' || (w ->> 'id'),
      'narration', left('Repair: ' || (w ->> 'title') || coalesce(' - ' || (w ->> 'asset'), '') || coalesce(' at ' || (w ->> 'unit'), '') || ' (Operations work order ' || (w ->> 'id') || ')', 500),
      'lines', v_lines)) || jsonb_build_object('reversed_first', v_rev);
end $$;

create or replace function fin.link_workorder_reopened(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w jsonb; v_school bigint; v_org uuid;
begin
  w := ops.link_workorder_info((p_event.payload ->> 'wo_id')::bigint);
  if w is null then return jsonb_build_object('skipped', 'work order not found'); end if;
  if w ->> 'status' = 'done' then return jsonb_build_object('skipped', 'done again'); end if;
  v_school := (w ->> 'school_id')::bigint;
  if core.account_of_school(v_school) is distinct from p_event.account_id then raise exception 'Work order is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'school:' || v_school, core.link_fin_source_name('school:' || v_school));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  return fin.link_reverse(p_event, v_org, 'ops_finance_assets', 'work_order', w ->> 'id', (p_event.created_at at time zone 'Asia/Kolkata')::date, 'work order reopened in Operations');
end $$;

revoke all on function fin.link_asset_added(core.link_event), fin.link_workorder_done(core.link_event), fin.link_workorder_reopened(core.link_event)
  from public, anon, authenticated, service_role;
select core.link_register_handler('asset.added', 'ops_finance_assets', 'finance', 'fin.link_asset_added');
select core.link_register_handler('workorder.done', 'ops_finance_assets', 'finance', 'fin.link_workorder_done');
select core.link_register_handler('workorder.reopened', 'ops_finance_assets', 'finance', 'fin.link_workorder_reopened');

-- ------------------------------------------------------------ Finance: screen functions
create or replace function fin._link_keys_ops_finance_assets(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', x.key, 'label', x.label, 'group', x.grp, 'default', x.code)), '[]'::jsonb)
    from (values ('repair:expense', 'Repairs and maintenance (expense)', 'Repairs', '5220'),
                 ('repair:labour', 'In-house repair labour (only when labour is posted)', 'Repairs', null)) x(key, label, grp, code)
$$;

-- Asset drafts and links of these books, with Operations' part (location, status, AMC, repairs) and Finance's (tag, cost).
create or replace function fin.link_assets(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_ops jsonb; v_rows jsonb;
begin
  if not coalesce(fin.has_role(p_org, 'viewer'), false) then return null; end if;
  if not core.link_on_org(p_org, 'ops_finance_assets') and not exists (select 1 from core.link_fin_asset where org_id = p_org) then return '[]'::jsonb; end if;
  v_ops := ops.link_asset_list(coalesce((select array_agg(ops_asset_id) from (select ops_asset_id from core.link_fin_asset where org_id = p_org and status <> 'dismissed' order by id desc limit 300) z), '{}'));
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'status', l.status, 'ops_asset_id', l.ops_asset_id, 'ops', v_ops -> l.ops_asset_id::text,
           'proposed_cost', l.proposed_cost, 'note', l.note, 'fin_asset_id', l.fin_asset_id, 'fin_tag', f.tag, 'fin_name', f.name, 'fin_cost', f.cost,
           'fin_status', f.status) order by (l.status = 'proposed') desc, l.id desc), '[]'::jsonb)
    into v_rows
    from (select * from core.link_fin_asset where org_id = p_org and status <> 'dismissed' order by id desc limit 300) l
    left join fin.asset f on f.id = l.fin_asset_id and f.org_id = p_org;
  return v_rows;
end $$;

-- Add a proposed Operations asset to the Finance register (accountants and above; Finance's own asset rules and audit apply).
create or replace function fin.link_asset_accept(p_org uuid, p_link bigint, p_class bigint, p_tag text, p_cost numeric, p_in_use_from date,
                                                 p_cost_centre bigint default null) returns text
language plpgsql security definer set search_path = '' as $$
declare l core.link_fin_asset; a jsonb; c fin.asset_class; v_id bigint;
begin
  if not (fin.has_role(p_org, 'accountant')) then return 'Only an accountant or the Finance head can add assets.'; end if;
  select * into l from core.link_fin_asset where id = p_link and org_id = p_org for update;
  if not found or l.status <> 'proposed' then return 'This asset draft is no longer open.'; end if;
  select * into c from fin.asset_class where id = p_class and org_id = p_org and active;
  if not found then return 'Choose an asset class of these books.'; end if;
  if p_cost is null or p_cost <= 0 then return 'Enter the cost.'; end if;
  if p_in_use_from is null then return 'Enter the date it was put to use.'; end if;
  if nullif(btrim(p_tag), '') is null then return 'Enter the asset tag.'; end if;
  if exists (select 1 from fin.asset where org_id = p_org and lower(tag) = lower(btrim(p_tag))) then return 'That tag is already used in these books.'; end if;
  if p_cost_centre is not null and not exists (select 1 from fin.cost_centre where id = p_cost_centre and org_id = p_org and active) then return 'Choose a cost centre of these books.'; end if;
  a := ops.link_asset_info(l.ops_asset_id);
  if a is null then return 'The Operations asset is gone.'; end if;
  insert into fin.asset (org_id, tag, name, class_id, cost, residual, purchase_date, in_use_from, method, life_years, book_rate,
                         cost_centre_id, location, serial_no, status, created_by)
  values (p_org, left(btrim(p_tag), 40), left(a ->> 'name', 160), c.id, round(p_cost, 2),
          round(p_cost * coalesce(c.residual_pct, 0) / 100, 2), nullif(a ->> 'purchase_date', '')::date, p_in_use_from, c.method, c.life_years, c.book_rate,
          p_cost_centre, left(coalesce(a ->> 'location', ''), 120), left(a ->> 'serial_no', 80), 'active', auth.uid())
  returning id into v_id;
  update core.link_fin_asset set fin_asset_id = v_id, status = 'linked', decided_by = auth.uid(), decided_at = now() where id = l.id;
  perform fin._log(p_org, 'change', 'added', 'link_asset', l.id::text, a ->> 'code', null, null, null,
                   jsonb_build_object('ops_asset', l.ops_asset_id, 'fin_asset', v_id));
  return null;
end $$;

-- Tie a proposal to an asset the books already hold, or dismiss it.
create or replace function fin.link_asset_attach(p_org uuid, p_link bigint, p_fin_asset bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare l core.link_fin_asset;
begin
  if not (fin.has_role(p_org, 'accountant')) then return 'Only an accountant or the Finance head can link assets.'; end if;
  select * into l from core.link_fin_asset where id = p_link and org_id = p_org for update;
  if not found then return 'Not found.'; end if;
  if p_fin_asset is null then
    update core.link_fin_asset set status = 'dismissed', fin_asset_id = null, decided_by = auth.uid(), decided_at = now() where id = l.id;
  else
    if not exists (select 1 from fin.asset where id = p_fin_asset and org_id = p_org) then return 'Choose an asset of these books.'; end if;
    if exists (select 1 from core.link_fin_asset where org_id = p_org and fin_asset_id = p_fin_asset and id <> l.id) then return 'That Finance asset is linked to another Operations asset.'; end if;
    update core.link_fin_asset set status = 'linked', fin_asset_id = p_fin_asset, decided_by = auth.uid(), decided_at = now() where id = l.id;
  end if;
  perform fin._log(p_org, 'change', 'changed', 'link_asset', l.id::text, null, null, null, null,
                   jsonb_build_object('ops_asset', l.ops_asset_id, 'fin_asset', p_fin_asset));
  return null;
end $$;

create or replace function fin.link_asset_backfill(p_org uuid, p_from date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_out jsonb := '[]'::jsonb; sid bigint;
begin
  if not fin._link_manage(p_org) then raise exception 'Only the Finance head can bring in existing records'; end if;
  if p_from is null or p_from < fin.today() - 800 then raise exception 'Choose a start date within the last two years'; end if;
  if not core.link_on_org(p_org, 'ops_finance_assets') then raise exception 'Switch the assets link on first'; end if;
  foreach sid in array fin._link_my_schools(p_org) loop
    v_out := v_out || jsonb_build_object('campus', sid, 'sent', ops.link_asset_backfill(sid, p_from));
  end loop;
  return v_out;
end $$;

revoke all on function fin._link_keys_ops_finance_assets(uuid) from public, anon, authenticated, service_role;
revoke all on function fin.link_assets(uuid), fin.link_asset_accept(uuid, bigint, bigint, text, numeric, date, bigint),
  fin.link_asset_attach(uuid, bigint, bigint), fin.link_asset_backfill(uuid, date) from public, anon;
grant execute on function fin.link_assets(uuid), fin.link_asset_accept(uuid, bigint, bigint, text, numeric, date, bigint),
  fin.link_asset_attach(uuid, bigint, bigint), fin.link_asset_backfill(uuid, date) to authenticated;

-- ------------------------------------------------------------ Operations sees Finance's part of a linked asset
create or replace function public.ops_asset_finance(p_asset bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a record; r jsonb;
begin
  select id, school_id, unit_id into a from ops.asset where id = p_asset and school_id = public.current_school_id();
  if a.id is null or not core.link_on_school(a.school_id, 'ops_finance_assets') then return null; end if;
  if not (coalesce(app.ops_in_unit(a.unit_id, 'viewer'), false) or coalesce(app.is_finance(), false) or coalesce(app.is_management(), false)) then return null; end if;
  select jsonb_build_object('status', l.status, 'books', o.name, 'tag', f.tag, 'cost', f.cost, 'in_use_from', f.in_use_from,
           'depreciation', (select coalesce(sum(d.amount), 0) from fin.v_asset_dep d where d.asset_id = f.id), 'fin_status', f.status)
    into r
    from core.link_fin_asset l join core.organisation o on o.id = l.org_id left join fin.asset f on f.id = l.fin_asset_id
   where l.ops_asset_id = a.id and l.status <> 'dismissed' order by l.id desc limit 1;
  return r;
end $$;
revoke all on function public.ops_asset_finance(bigint) from public, anon;
grant execute on function public.ops_asset_finance(bigint) to authenticated;

commit;
notify pgrst, 'reload schema';
