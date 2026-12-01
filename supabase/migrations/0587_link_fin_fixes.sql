-- 0587 Money links into Finance, part 8 (LINK-C): review fixes.
--   * fin.link_reverse: a draft the link made (waiting for approval, or a purchase bill left to check) whose source is then
--     cancelled or reversed gets a "Do not post ... delete this draft" note, shown in Finance > Linked postings.
--   * public.post_fees_to_finance (the older nightly sync, same organisation for both products): besides skipping campuses whose
--     link is on, it never posts a payment the link already posted (so switching the link off later cannot post it twice).
--     LIVE definition patched in place.
--   * fin.link_map_set refuses GST 12% and 28% (withdrawn from 22 Sep 2025; Finance refuses them on new documents).
--   * fin.demo_extend_zlink replays 120 days, and sends the HR demo's runs again (new run ids every night).
-- Idempotent. Needs 0580-0586.
begin;

-- Reverse every posted voucher a source row made (all parts not yet reversed) with opposite journals dated p_date.
-- A draft still waiting (approval or a check) is not posted: its note tells Finance to delete it instead.
create or replace function fin.link_reverse(p_event core.link_event, p_org uuid, p_link text, p_source_kind text, p_source_id text,
                                            p_date date, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x record; v_res jsonb; v_out jsonb := '[]'::jsonb; v_drafts jsonb := '[]'::jsonb; v_lines jsonb;
begin
  for x in
    select l.*, v.status vstatus, v.number vnumber from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.org_id = l.org_id
     where l.org_id = p_org and l.link_key = p_link and l.source_kind = p_source_kind and l.source_id = p_source_id
       and l.part not like 'rev:%' and l.measure <> 'reversal'
       and not exists (select 1 from core.link_fin_voucher r where r.org_id = l.org_id and r.link_key = l.link_key and r.source_kind = l.source_kind
                         and r.source_id = l.source_id and r.part = 'rev:' || l.part
                         and exists (select 1 from fin.voucher rv where rv.id = r.voucher_id))
     order by l.id
  loop
    if x.vstatus = 'draft' then
      -- never posted: nothing to reverse, but the draft must not be posted now; say so where Finance shows it
      v_drafts := v_drafts || to_jsonb(x.voucher_id);
      update core.link_fin_voucher set note = left('Do not post: the source was cancelled or reversed on ' || to_char(p_date, 'DD Mon YYYY')
                                                    || coalesce(' (' || p_reason || ')', '') || '. Delete this draft.', 300)
       where id = x.id;
      continue;
    end if;
    if x.vstatus <> 'posted' then continue; end if;
    select jsonb_agg(jsonb_build_object('account_id', g.account_id, 'party_id', g.party_id, 'debit', g.credit, 'credit', g.debit,
                                        'memo', 'Reversal', 'cost_centre_id', g.cost_centre_id) order by g.id)
      into v_lines from fin.gl_entry g where g.voucher_id = x.voucher_id and not g.is_reversal;
    v_res := fin.link_post(p_event, p_org, p_link, p_source_kind, p_source_id, 'rev:' || x.part, 'reversal', -x.amount,
      jsonb_build_object('kind', 'journal', 'date', p_date, 'reference', left('Reversal of ' || coalesce(x.vnumber, ''), 80),
                         'narration', left('Reversal of ' || coalesce(x.vnumber, '#' || x.voucher_id) || coalesce(': ' || p_reason, ''), 500),
                         'lines', v_lines));
    v_out := v_out || v_res;
  end loop;
  return jsonb_build_object('reversed', v_out, 'drafts_to_delete', v_drafts);
end $$;

create or replace function fin.demo_extend_zlink(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org); v_keys text[] := fin._link_money_keys(); n int;
begin
  if v_acc is null or not exists (select 1 from fin.demo_site d where d.org_id = p_org) then return; end if;
  if not exists (select 1 from core.link_setting s where s.account_id = v_acc and s.enabled and s.link_key = any(v_keys)) then return; end if;
  insert into core.link_fin_route (account_id, source_ref, org_id)
  select v_acc, x.ref, p_org from (select 'school:' || s as ref from core.account_schools(v_acc) s
                                    union all select 'org:' || h from core.account_orgs(v_acc, 'hr') h) x
  on conflict (account_id, source_ref) do update set org_id = excluded.org_id, set_at = now()
    where core.link_fin_route.org_id not in (select core.account_orgs(v_acc, 'finance'));
  -- re-deliver the last 30 days of money-link events (their postings went with the old books)
  delete from core.link_delivery d using core.link_event e, core.link_handler h
   where d.event_id = e.id and d.handler_id = h.id and e.account_id = v_acc and h.target_product = 'finance' and h.link_key = any(v_keys)
     and e.created_at > now() - interval '120 days';
  update core.link_event e set status = 'pending', attempts = 0, next_try = now(), last_error = null, done_at = null
   where e.account_id = v_acc and e.created_at > now() - interval '120 days' and e.status in ('done', 'dead', 'skipped')
     and exists (select 1 from core.link_handler h where h.event_kind = e.kind and h.target_product = 'finance' and h.link_key = any(v_keys));
  get diagnostics n = row_count;
  -- the HR demo is rebuilt with new payroll run ids each night: send its approved and paid runs again
  perform hr.link_backfill(h, (current_date - 120)) from core.account_orgs(v_acc, 'hr') h;
  perform fin._log(p_org, 'change', 'changed', 'demo', 'zlink', 'Linked postings replayed', null, null, null, jsonb_build_object('events', n));
end $$;
create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), chr(13), ''); d2 text;
begin
  if position(p_repl in d) > 0 then return; end if;     -- already patched
  d2 := replace(d, p_find, p_repl);
  if d2 = d then raise exception 'patch did not apply to %', p_sig; end if;
  execute d2;
end $$;
select pg_temp._patch('public.post_fees_to_finance(bigint)', '        where p.school_id = sc.id and p.fin_voucher_id is null',
  '        where p.school_id = sc.id and p.fin_voucher_id is null and not exists (select 1 from core.link_fin_voucher lv where lv.link_key = ''campustwin_finance_fees'' and lv.source_kind = ''fee_payment'' and lv.source_id = p.id::text)');

-- One ledger choice. Null account = back to the default. Only accounts and cost centres of these books.
create or replace function fin.link_map_set(p_org uuid, p_link text, p_key text, p_account bigint, p_cost_centre bigint default null,
                                            p_tax numeric default null) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not fin._link_manage(p_org) then return 'Only the Finance head can change the posting map.'; end if;
  if not (p_link = any(fin._link_money_keys())) then return 'Unknown link.'; end if;
  if p_key is null or char_length(p_key) not between 1 and 120 then return 'Unknown item.'; end if;
  if p_account is not null and not exists (select 1 from fin.account a where a.id = p_account and a.org_id = p_org and a.active and not a.is_group) then
    return 'Choose an active ledger of these books.';
  end if;
  if p_cost_centre is not null and not exists (select 1 from fin.cost_centre c where c.id = p_cost_centre and c.org_id = p_org and c.active) then
    return 'Choose an active cost centre of these books.';
  end if;
  if p_tax in (12, 28) then return 'GST 12% and 28% were withdrawn from 22 September 2025. Choose 5%, 18% or 40%.'; end if;
  if p_tax is not null and p_tax not in (0, 0.25, 3, 5, 18, 40) then return 'Choose a GST rate.'; end if;
  if p_account is null and p_cost_centre is null and p_tax is null then
    delete from fin.link_map where org_id = p_org and link_key = p_link and source_key = p_key;
  else
    insert into fin.link_map (org_id, link_key, source_key, account_id, cost_centre_id, tax_rate, updated_by)
    values (p_org, p_link, p_key, p_account, p_cost_centre, p_tax, auth.uid())
    on conflict (org_id, link_key, source_key) do update
      set account_id = excluded.account_id, cost_centre_id = excluded.cost_centre_id, tax_rate = excluded.tax_rate,
          updated_by = excluded.updated_by, updated_at = now();
  end if;
  return null;
end $$;

revoke all on function fin.link_reverse(core.link_event, uuid, text, text, text, date, text), fin.demo_extend_zlink(uuid, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function fin.link_map_set(uuid, text, text, bigint, bigint, numeric) from public, anon;
grant execute on function fin.link_map_set(uuid, text, text, bigint, bigint, numeric) to authenticated;

commit;
notify pgrst, 'reload schema';
