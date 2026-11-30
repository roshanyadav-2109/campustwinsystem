-- 0331b: the bills still to pay, with the vendor's bank details status and whether the bill is already in an open payment batch.
-- One set-based call for the "new payment batch" screen (the Worker cannot call fin.outstanding once per bill).
begin;

create or replace function fin.bank_open_bills(p_org uuid, p_limit integer default 300)
returns table (id bigint, number text, date date, due_date date, party_id bigint, party text, total numeric, outstanding numeric, has_bank boolean, bank_changed boolean, in_batch boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not fin._bank_manage(p_org) then raise exception 'Not allowed'; end if;
  return query
    select v.id, v.number, v.date, v.due_date, v.party_id, p.name,
           v.total, v.total - coalesce(a.paid, 0), pb.party_id is not null, coalesce(pb.updated_at > now() - interval '14 days', false),
           exists (select 1 from fin.pay_item i where i.bill_id = v.id and i.live)
      from fin.voucher v
      join fin.party p on p.id = v.party_id
      left join fin.party_bank pb on pb.org_id = v.org_id and pb.party_id = v.party_id
      left join lateral (select sum(al.amount) paid from fin.allocation al join fin.voucher pv on pv.id = al.voucher_id
                          where al.against_id = v.id and pv.status = 'posted') a on true
     where v.org_id = p_org and v.kind = 'purchase_bill' and v.status = 'posted' and v.total - coalesce(a.paid, 0) > 0
     order by coalesce(v.due_date, v.date), v.id
     limit least(greatest(coalesce(p_limit, 300), 1), 1000);
end $$;

-- Year close is also blocked while bank statement lines dated in that year are still open (neither matched nor set aside).
-- Keeps package B's draft-voucher blocker (live definition taken first) and adds the bank one.
create or replace function fin.year_close_blockers(p_org uuid, p_fy text)
returns table (blocker text, detail text)
language sql stable security definer set search_path = '' as $$
  select 'unposted vouchers', count(*)::text || ' draft voucher(s) dated in ' || p_fy
  from fin.voucher where org_id = p_org and status = 'draft'
    and date between fin.fy_start(p_fy) and ((fin.fy_start(p_fy) + interval '1 year')::date - 1)
    and fin.role(p_org) is not null
  having count(*) > 0
  union all
  select 'unreconciled bank lines', count(*)::text || ' bank statement line(s) dated in ' || p_fy || ' are not matched or set aside'
  from fin.bank_statement_line where org_id = p_org and status = 'open'
    and txn_date between fin.fy_start(p_fy) and ((fin.fy_start(p_fy) + interval '1 year')::date - 1)
    and fin.role(p_org) is not null
  having count(*) > 0
$$;

revoke execute on function fin.bank_open_bills(uuid, integer) from public, anon;
grant execute on function fin.bank_open_bills(uuid, integer) to authenticated;
notify pgrst, 'reload schema';
commit;
