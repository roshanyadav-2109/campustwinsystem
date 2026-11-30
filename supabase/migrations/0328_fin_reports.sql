-- Eternity Finance, core reports (package B). Every report is one set-based SQL
-- function over the ledger, role-checked per organisation, returning aggregated
-- rows (the Worker only formats). Year-end closing entries (is_closing) are left
-- out of income and expense figures, so a closed year still shows its own result;
-- they are included in balance sheet figures, where they carry the surplus into
-- equity.
--   rpt_trial_balance   opening, movement, closing per account (+ unmoved surplus row)
--   rpt_pnl             profit and loss / income and expenditure, optional comparison, cost centre, fund
--   rpt_balance_sheet   standard or trust format (corpus, restricted funds, surplus)
--   rpt_receipts_payments  opening and closing cash and bank, receipts and payments by head
--   rpt_ledger          ledger of an account or of all cash / bank accounts (cash and bank book), filters
--   rpt_day_book        every voucher of a period
--   rpt_cost_centre_summary, rpt_fund_summary
-- Idempotent.

begin;

create or replace function fin.rpt_trial_balance(p_org uuid, p_from date, p_to date)
returns table (account_id bigint, code text, name text, root_type text, account_type text,
               opening numeric, debit numeric, credit numeric, closing numeric)
language sql stable security definer set search_path = '' as $$
  with ok as (select fin.role(p_org) is not null as allowed),
  fy as (select make_date(case when extract(month from p_from) >= 4 then extract(year from p_from)::int else extract(year from p_from)::int - 1 end, 4, 1) d),
  acc as (
    select a.id, a.code, a.name, a.root_type, a.account_type,
      coalesce(sum(g.debit - g.credit) filter (where g.date < p_from
        and (a.root_type in ('asset', 'liability', 'equity') or (g.date >= (select d from fy) and not g.is_closing))), 0) o,
      coalesce(sum(g.debit) filter (where g.date between p_from and p_to and (a.root_type in ('asset', 'liability', 'equity') or not g.is_closing)), 0) d,
      coalesce(sum(g.credit) filter (where g.date between p_from and p_to and (a.root_type in ('asset', 'liability', 'equity') or not g.is_closing)), 0) c,
      coalesce(sum(g.debit - g.credit) filter (where g.date <= p_to
        and (a.root_type in ('asset', 'liability', 'equity') or (g.date >= (select d from fy) and not g.is_closing))), 0) cl
    from fin.account a
    left join fin.gl_entry g on g.account_id = a.id and g.org_id = p_org
    where a.org_id = p_org and not a.is_group and (select allowed from ok)
    group by a.id
  ),
  -- profit and loss of earlier years (and closing transfers) sitting outside the account rows, so the totals balance
  carry as (
    select coalesce(sum(g.debit - g.credit) filter (where g.date < p_from and (g.date < (select d from fy) or g.is_closing)), 0) o,
           coalesce(sum(g.debit) filter (where g.date between p_from and p_to and g.is_closing), 0) d,
           coalesce(sum(g.credit) filter (where g.date between p_from and p_to and g.is_closing), 0) c,
           coalesce(sum(g.debit - g.credit) filter (where g.date <= p_to and (g.date < (select d from fy) or g.is_closing)), 0) cl
    from fin.gl_entry g join fin.account a on a.id = g.account_id
    where g.org_id = p_org and a.root_type in ('income', 'expense') and (select allowed from ok)
  )
  select id, acc.code, acc.name, acc.root_type, acc.account_type, o, d, c, cl from acc
  union all
  select null::bigint, '', 'Surplus of earlier years (not yet transferred)', 'equity', null, o, d, c, cl
  from carry where (o <> 0 or d <> 0 or c <> 0 or cl <> 0)
  order by 2
$$;

create or replace function fin.rpt_pnl(p_org uuid, p_from date, p_to date, p_cc bigint default null, p_fund bigint default null,
                                       p_prev_from date default null, p_prev_to date default null)
returns table (account_id bigint, code text, name text, root_type text, parent_id bigint, group_code text, group_name text,
               amount numeric, prev_amount numeric)
language sql stable security definer set search_path = '' as $$
  with ok as (select fin.role(p_org) is not null as allowed)
  select a.id, a.code, a.name, a.root_type, a.parent_id, p.code, p.name,
    coalesce(sum(case when a.root_type = 'income' then g.credit - g.debit else g.debit - g.credit end)
             filter (where g.date between p_from and p_to), 0),
    coalesce(sum(case when a.root_type = 'income' then g.credit - g.debit else g.debit - g.credit end)
             filter (where p_prev_from is not null and g.date between p_prev_from and p_prev_to), 0)
  from fin.gl_entry g
  join fin.account a on a.id = g.account_id
  left join fin.account p on p.id = a.parent_id
  where g.org_id = p_org and a.root_type in ('income', 'expense') and not g.is_closing and (select allowed from ok)
    and (g.date between p_from and p_to or (p_prev_from is not null and g.date between p_prev_from and p_prev_to))
    and (p_cc is null or g.cost_centre_id = p_cc) and (p_fund is null or g.fund_id = p_fund)
  group by a.id, p.id
  having sum(g.debit) + sum(g.credit) <> 0
  order by a.root_type desc, a.code
$$;

-- section, sort: assets 10 20; liabilities 30; equity / corpus 40; funds 45; surplus 50.
create or replace function fin.rpt_balance_sheet(p_org uuid, p_as_on date, p_format text default 'standard')
returns table (section text, sort int, account_id bigint, code text, name text, amount numeric)
language sql stable security definer set search_path = '' as $$
  with ok as (select fin.role(p_org) is not null as allowed),
  g as (
    select a.id account_id, a.code, a.name, a.root_type, a.account_type, gl.fund_id, f.kind fund_kind, f.code fund_code, f.name fund_name,
           sum(gl.debit - gl.credit) n
    from fin.gl_entry gl
    join fin.account a on a.id = gl.account_id
    left join fin.fund f on f.id = gl.fund_id
    where gl.org_id = p_org and gl.date <= p_as_on and (select allowed from ok)
    group by a.id, a.code, a.name, a.root_type, a.account_type, gl.fund_id, f.kind, f.code, f.name
  ),
  restricted as (select (p_format = 'trust') t)
  select 'Fixed assets', 10, account_id, code, name, sum(n) from g where root_type = 'asset' and account_type = 'fixed_asset' group by 3, 4, 5 having sum(n) <> 0
  union all
  select 'Current assets', 20, account_id, code, name, sum(n) from g where root_type = 'asset' and coalesce(account_type, '') <> 'fixed_asset' group by 3, 4, 5 having sum(n) <> 0
  union all
  select case when (select t from restricted) then 'Current liabilities' else 'Liabilities' end, 30, account_id, code, name, -sum(n)
    from g where root_type = 'liability' group by 3, 4, 5 having sum(n) <> 0
  union all
  select case when (select t from restricted) then 'Corpus and general funds' else 'Capital and reserves' end, 40, account_id, code, name, -sum(n)
    from g where root_type = 'equity' and (not (select t from restricted) or fund_kind is null or fund_kind = 'general')
    group by 3, 4, 5 having sum(n) <> 0
  union all
  -- trust format: each restricted, FCRA or endowment fund on its own line (its equity and its own surplus)
  select 'Restricted and earmarked funds', 45, null::bigint, fund_code, fund_name, -sum(n)
    from g where (select t from restricted) and fund_kind in ('restricted', 'fcra', 'endowment') and root_type in ('equity', 'income', 'expense')
    group by fund_code, fund_name having sum(n) <> 0
  union all
  select case when (select t from restricted) then 'Surplus / (deficit) of general funds' else 'Surplus not yet transferred' end, 50,
         null::bigint, '', case when (select t from restricted) then 'General fund surplus not yet transferred' else 'Surplus not yet transferred' end, -sum(n)
    from g where root_type in ('income', 'expense')
      and (not (select t from restricted) or fund_kind is null or fund_kind = 'general')
    having sum(n) <> 0
  order by 2, 4
$$;

create or replace function fin.rpt_receipts_payments(p_org uuid, p_from date, p_to date)
returns table (side text, account_id bigint, code text, name text, amount numeric)
language sql stable security definer set search_path = '' as $$
  with ok as (select fin.role(p_org) is not null as allowed),
  cb as (select id from fin.account where org_id = p_org and account_type in ('cash', 'bank') and (select allowed from ok)),
  v as (
    select g.voucher_id, sum(g.debit - g.credit) filter (where g.account_id in (select id from cb)) net
    from fin.gl_entry g
    where g.org_id = p_org and g.date between p_from and p_to and (select allowed from ok)
    group by g.voucher_id
    having coalesce(sum(g.debit - g.credit) filter (where g.account_id in (select id from cb)), 0) <> 0
  ),
  heads as (
    select case when v.net > 0 then 'receipt' else 'payment' end side, a.id account_id, a.code, a.name,
           sum(case when v.net > 0 then g.credit - g.debit else g.debit - g.credit end) amount
    from fin.gl_entry g
    join v on v.voucher_id = g.voucher_id
    join fin.account a on a.id = g.account_id
    where g.org_id = p_org and g.date between p_from and p_to and g.account_id not in (select id from cb)
    group by 1, 2, 3, 4
    having sum(case when v.net > 0 then g.credit - g.debit else g.debit - g.credit end) <> 0
  ),
  bal as (
    select a.id, a.code, a.name,
           coalesce(sum(g.debit - g.credit) filter (where g.date < p_from), 0) o,
           coalesce(sum(g.debit - g.credit) filter (where g.date <= p_to), 0) c
    from fin.account a left join fin.gl_entry g on g.account_id = a.id and g.org_id = p_org
    where a.id in (select id from cb) group by a.id
  )
  select 'opening', id, code, name, o from bal where o <> 0
  union all select side, account_id, heads.code, heads.name, amount from heads
  union all select 'closing', id, code, name, c from bal where c <> 0
  order by 1 desc, 3
$$;

-- Ledger of one account, or of every cash / bank account (cash book, bank book).
-- balance runs per account from its opening balance. Debit-minus-credit, positive = debit.
create or replace function fin.rpt_ledger(p_org uuid, p_from date, p_to date, p_account bigint default null, p_type text default null,
                                          p_party bigint default null, p_cc bigint default null, p_fund bigint default null,
                                          p_limit int default 2000, p_offset int default 0)
returns table (row_type text, account_id bigint, code text, name text, entry_id bigint, date date, voucher_id bigint,
               voucher_kind text, voucher_number text, party_name text, counter text, narration text,
               debit numeric, credit numeric, balance numeric, is_reversal boolean)
language sql stable security definer set search_path = '' as $$
  with ok as (select fin.role(p_org) is not null as allowed),
  fy as (select make_date(case when extract(month from p_from) >= 4 then extract(year from p_from)::int else extract(year from p_from)::int - 1 end, 4, 1) d),
  accts as (
    select a.id, a.code, a.name, a.root_type from fin.account a
    where a.org_id = p_org and not a.is_group and (select allowed from ok)
      and ((p_account is not null and a.id = p_account) or (p_account is null and p_type is not null and a.account_type = p_type))
  ),
  ent as (
    select g.id, g.account_id, g.date, g.voucher_id, g.party_id, g.narration, g.debit, g.credit, g.is_reversal
    from fin.gl_entry g join accts a on a.id = g.account_id
    where g.org_id = p_org and g.date <= p_to
      and (p_party is null or g.party_id = p_party) and (p_cc is null or g.cost_centre_id = p_cc) and (p_fund is null or g.fund_id = p_fund)
      and (a.root_type in ('asset', 'liability', 'equity') or (g.date >= (select d from fy) and not g.is_closing))
  ),
  opening as (select account_id, coalesce(sum(debit - credit), 0) n from ent where date < p_from group by account_id),
  seq as (
    select 0 ord, a.id account_id, null::bigint id, null::date date, null::bigint voucher_id, null::bigint party_id, null::text narration,
           0::numeric debit, 0::numeric credit, false is_reversal, coalesce(o.n, 0) n
    from accts a left join opening o on o.account_id = a.id
    union all
    select 1, account_id, id, date, voucher_id, party_id, narration, debit, credit, is_reversal, debit - credit
    from ent where date >= p_from
  ),
  run as (
    select s.*, sum(s.n) over (partition by s.account_id order by s.ord, s.date, s.id) bal from seq s
  ),
  page as (
    select r.*, a.code, a.name from run r join accts a on a.id = r.account_id
    order by a.code, r.ord, r.date, r.id
    limit greatest(least(coalesce(p_limit, 2000), 10000), 1) offset greatest(coalesce(p_offset, 0), 0)
  )
  select case when pg.ord = 0 then 'opening' else 'entry' end, pg.account_id, pg.code, pg.name, pg.id, pg.date, pg.voucher_id,
         v.kind, v.number, pt.name,
         (select string_agg(distinct a2.name, ', ') from fin.gl_entry g2 join fin.account a2 on a2.id = g2.account_id
           where g2.voucher_id = pg.voucher_id and g2.account_id <> pg.account_id),
         coalesce(pg.narration, v.narration), pg.debit, pg.credit, pg.bal, pg.is_reversal
  from page pg
  left join fin.voucher v on v.id = pg.voucher_id
  left join fin.party pt on pt.id = pg.party_id
  order by pg.code, pg.ord, pg.date, pg.id
$$;

create or replace function fin.rpt_day_book(p_org uuid, p_from date, p_to date, p_kinds text[] default null,
                                            p_limit int default 2000, p_offset int default 0)
returns table (voucher_id bigint, date date, number text, kind text, status text, party_name text, narration text, amount numeric)
language sql stable security definer set search_path = '' as $$
  select v.id, v.date, v.number, v.kind, v.status, p.name, v.narration, coalesce(v.total, v.amount)
  from fin.voucher v left join fin.party p on p.id = v.party_id
  where v.org_id = p_org and fin.role(p_org) is not null and v.status in ('posted', 'cancelled')
    and v.date between p_from and p_to and (p_kinds is null or v.kind = any (p_kinds))
  order by v.date, v.number
  limit greatest(least(coalesce(p_limit, 2000), 10000), 1) offset greatest(coalesce(p_offset, 0), 0)
$$;

create or replace function fin.rpt_cost_centre_summary(p_org uuid, p_from date, p_to date, p_fund bigint default null)
returns table (cost_centre_id bigint, code text, name text, category text, income numeric, expense numeric, net numeric)
language sql stable security definer set search_path = '' as $$
  select c.id, coalesce(c.code, ''), coalesce(c.name, 'Not assigned'), c.category,
    coalesce(sum(g.credit - g.debit) filter (where a.root_type = 'income'), 0),
    coalesce(sum(g.debit - g.credit) filter (where a.root_type = 'expense'), 0),
    coalesce(sum(g.credit - g.debit), 0)
  from fin.gl_entry g
  join fin.account a on a.id = g.account_id
  left join fin.cost_centre c on c.id = g.cost_centre_id
  where g.org_id = p_org and fin.role(p_org) is not null and a.root_type in ('income', 'expense') and not g.is_closing
    and g.date between p_from and p_to and (p_fund is null or g.fund_id = p_fund)
  group by c.id
  having sum(g.debit) + sum(g.credit) <> 0
  order by 2
$$;

-- Per fund: balance carried in, income, expense, balance at the end (equity and surplus of that fund).
create or replace function fin.rpt_fund_summary(p_org uuid, p_from date, p_to date)
returns table (fund_id bigint, code text, name text, kind text, opening numeric, income numeric, expense numeric, closing numeric)
language sql stable security definer set search_path = '' as $$
  select f.id, coalesce(f.code, ''), coalesce(f.name, 'No fund'), f.kind,
    coalesce(sum(g.credit - g.debit) filter (where g.date < p_from and a.root_type in ('equity', 'income', 'expense')), 0),
    coalesce(sum(g.credit - g.debit) filter (where g.date between p_from and p_to and a.root_type = 'income' and not g.is_closing), 0),
    coalesce(sum(g.debit - g.credit) filter (where g.date between p_from and p_to and a.root_type = 'expense' and not g.is_closing), 0),
    coalesce(sum(g.credit - g.debit) filter (where g.date <= p_to and a.root_type in ('equity', 'income', 'expense')), 0)
  from fin.gl_entry g
  join fin.account a on a.id = g.account_id
  left join fin.fund f on f.id = g.fund_id
  where g.org_id = p_org and fin.role(p_org) is not null and g.date <= p_to
  group by f.id
  having coalesce(sum(g.credit - g.debit) filter (where g.date <= p_to and a.root_type in ('equity', 'income', 'expense')), 0) <> 0
      or coalesce(sum(g.credit - g.debit) filter (where g.date between p_from and p_to and a.root_type in ('income', 'expense') and not g.is_closing), 0) <> 0
  order by 2
$$;

-- Opening balance entries sit on the day before the year starts, so every report shows them as the
-- opening column (the voucher itself is dated the first day of the year).
create or replace function fin.post_opening(p_org uuid, p_fy text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_dr numeric(15,2); v_cr numeric(15,2); v_id bigint; v_n integer; v_number text; v_date date;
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

revoke all on function
  fin.rpt_trial_balance(uuid, date, date), fin.rpt_pnl(uuid, date, date, bigint, bigint, date, date),
  fin.rpt_balance_sheet(uuid, date, text), fin.rpt_receipts_payments(uuid, date, date),
  fin.rpt_ledger(uuid, date, date, bigint, text, bigint, bigint, bigint, int, int),
  fin.rpt_day_book(uuid, date, date, text[], int, int), fin.rpt_cost_centre_summary(uuid, date, date, bigint),
  fin.rpt_fund_summary(uuid, date, date) from public, anon;
grant execute on function
  fin.rpt_trial_balance(uuid, date, date), fin.rpt_pnl(uuid, date, date, bigint, bigint, date, date),
  fin.rpt_balance_sheet(uuid, date, text), fin.rpt_receipts_payments(uuid, date, date),
  fin.rpt_ledger(uuid, date, date, bigint, text, bigint, bigint, bigint, int, int),
  fin.rpt_day_book(uuid, date, date, text[], int, int), fin.rpt_cost_centre_summary(uuid, date, date, bigint),
  fin.rpt_fund_summary(uuid, date, date) to authenticated, service_role;

commit;
