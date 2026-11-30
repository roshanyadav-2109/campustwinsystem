-- Eternity Finance, fee reports (package C). Every report is one set-based SQL function with a date range, so the
-- screens and CSV files only format the rows. A cashier sees only the receipts they took; finance staff see all.
-- Idempotent.

begin;

-- ------------------------------------------------------------ defaulters
-- Payers with money overdue at p_as_of, with ageing. p_min_days: at least this many days past the oldest due date.
create or replace function fin.fee_defaulters(p_org uuid, p_as_of date default null, p_min_days integer default 1, p_class text default null,
                                              p_limit integer default 500, p_offset integer default 0)
returns table (payer_id bigint, admission_no text, name text, class_key text, section text, guardian_name text, phone text, email text,
               overdue numeric, not_yet_due numeric, oldest_due date, days_overdue integer,
               age_0_30 numeric, age_31_60 numeric, age_61_90 numeric, age_over_90 numeric, total_rows bigint)
language sql stable security definer set search_path = '' as $$
  with x as (select coalesce(p_as_of, fin.today()) d)
  select p.id, p.admission_no, p.name, p.class_key, p.section, p.guardian_name, p.phone, p.email,
         sum(l.balance) filter (where l.due_date < x.d),
         coalesce(sum(l.balance) filter (where l.due_date >= x.d), 0),
         min(l.due_date) filter (where l.due_date < x.d),
         (x.d - min(l.due_date) filter (where l.due_date < x.d))::integer,
         coalesce(sum(l.balance) filter (where x.d - l.due_date between 1 and 30), 0),
         coalesce(sum(l.balance) filter (where x.d - l.due_date between 31 and 60), 0),
         coalesce(sum(l.balance) filter (where x.d - l.due_date between 61 and 90), 0),
         coalesce(sum(l.balance) filter (where x.d - l.due_date > 90), 0),
         count(*) over ()
    from x, fin.fee_demand_line l
    join fin.fee_demand d on d.id = l.demand_id and d.status = 'open'
    join fin.payer p on p.id = l.payer_id
   where fin._fee_read(p_org) and l.org_id = p_org and l.balance > 0
     and (p_class is null or p.class_key = p_class)
   group by p.id, x.d
  having sum(l.balance) filter (where l.due_date < x.d) > 0
     and (x.d - min(l.due_date) filter (where l.due_date < x.d)) >= coalesce(p_min_days, 0)
   order by 9 desc, p.name
   limit least(coalesce(p_limit, 500), 20000) offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Ageing by class: what is not yet due and what is overdue by band.
create or replace function fin.fee_ageing(p_org uuid, p_as_of date default null)
returns table (class_key text, payers bigint, not_yet_due numeric, age_0_30 numeric, age_31_60 numeric, age_61_90 numeric, age_over_90 numeric, total numeric)
language sql stable security definer set search_path = '' as $$
  with x as (select coalesce(p_as_of, fin.today()) d)
  select coalesce(p.class_key, '(none)'), count(distinct p.id),
         coalesce(sum(l.balance) filter (where l.due_date >= x.d), 0),
         coalesce(sum(l.balance) filter (where x.d - l.due_date between 1 and 30), 0),
         coalesce(sum(l.balance) filter (where x.d - l.due_date between 31 and 60), 0),
         coalesce(sum(l.balance) filter (where x.d - l.due_date between 61 and 90), 0),
         coalesce(sum(l.balance) filter (where x.d - l.due_date > 90), 0),
         sum(l.balance)
    from x, fin.fee_demand_line l
    join fin.fee_demand d on d.id = l.demand_id and d.status = 'open'
    join fin.payer p on p.id = l.payer_id
   where fin._fee_read(p_org) and l.org_id = p_org and l.balance > 0
   group by coalesce(p.class_key, '(none)')
   order by 1
$$;

-- The receivable ledger agrees with the fee books: demands still due, less advances held, equals the receivable account
-- for all payers. difference must be zero.
create or replace function fin.fee_receivable_check(p_org uuid)
returns table (demand_balance numeric, advance_held numeric, fee_position numeric, ledger_balance numeric, difference numeric)
language sql stable security definer set search_path = '' as $$
  with a as (select coalesce(sum(l.balance), 0) b from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id
              where l.org_id = p_org and d.status <> 'cancelled'),
  b as (select coalesce(sum(r.advance), 0) v from fin.fee_receipt r where r.org_id = p_org and r.status = 'posted'),
  c as (select coalesce(sum(g.debit - g.credit), 0) v from fin.gl_entry g join fin.settings s on s.org_id = g.org_id and s.receivable_account = g.account_id
         where g.org_id = p_org and g.party_id in (select party_id from fin.payer where org_id = p_org))
  select a.b, b.v, a.b - b.v, c.v, a.b - b.v - c.v from a, b, c where fin._fee_all(p_org)
$$;

-- ------------------------------------------------------------ collection
-- Money received in a period, grouped by day, mode, cashier, head or class.
create or replace function fin.fee_collection(p_org uuid, p_from date, p_to date, p_by text default 'day', p_cashier uuid default null)
returns table (bucket text, receipts bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  with me as (select fin._fee_all(p_org) as everyone),
  rc as (select r.* from fin.fee_receipt r, me
          where r.org_id = p_org and r.status = 'posted' and r.receipt_date between p_from and p_to
            and fin._fee_read(p_org) and (me.everyone or coalesce(r.cashier_id = auth.uid(), false))
            and (p_cashier is null or r.cashier_id = p_cashier))
  select to_char(receipt_date, 'YYYY-MM-DD'), count(*), sum(amount) from rc where p_by = 'day' group by 1
  union all select mode, count(*), sum(amount) from rc where p_by = 'mode' group by 1
  union all select coalesce(u.email, rc.cashier_id::text, '(unknown)'), count(*), sum(rc.amount)
              from rc left join auth.users u on u.id = rc.cashier_id where p_by = 'cashier' group by 1
  union all select coalesce(pa.class_key, '(none)'), count(*), sum(rc.amount) from rc join fin.payer pa on pa.id = rc.payer_id where p_by = 'class' group by 1
  union all select h.name, count(distinct rc.id), sum(a.amount)
              from rc join fin.fee_receipt_alloc a on a.receipt_id = rc.id and not a.reversed
              join fin.fee_demand_line l on l.id = a.line_id join fin.fee_head h on h.id = l.head_id where p_by = 'head' group by 1
  union all select 'Advance (not yet applied)', count(*), sum(advance) from rc where p_by = 'head' and advance > 0
  order by 1
$$;

-- Demanded, concession, waived, collected and outstanding by head for demands falling due in a period.
create or replace function fin.fee_by_head(p_org uuid, p_from date, p_to date)
returns table (head text, kind text, demanded numeric, concession numeric, waived numeric, collected numeric, outstanding numeric)
language sql stable security definer set search_path = '' as $$
  select h.name, h.kind, sum(l.gross), sum(l.concession), sum(l.waived), sum(l.paid), sum(l.balance)
    from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id and d.status <> 'cancelled'
    join fin.fee_head h on h.id = l.head_id
   where fin._fee_all(p_org) and l.org_id = p_org and l.due_date between p_from and p_to
   group by h.id order by h.name
$$;

-- Concessions and waivers given, payer by payer.
create or replace function fin.fee_concessions(p_org uuid, p_from date, p_to date)
returns table (payer_id bigint, admission_no text, name text, class_key text, category text, gross numeric, concession numeric, waived numeric)
language sql stable security definer set search_path = '' as $$
  select p.id, p.admission_no, p.name, p.class_key, p.category, sum(d.gross), sum(d.concession), sum(d.waived)
    from fin.fee_demand d join fin.payer p on p.id = d.payer_id
   where fin._fee_all(p_org) and d.org_id = p_org and d.demand_date between p_from and p_to and d.status <> 'cancelled'
   group by p.id having sum(d.concession) + sum(d.waived) > 0
   order by sum(d.concession) + sum(d.waived) desc, p.name
   limit 20000
$$;

-- One payer's ledger: demands, receipts, waivers and refunds with a running balance (positive = owes).
create or replace function fin.fee_payer_statement(p_org uuid, p_payer bigint)
returns table (date date, voucher text, kind text, narration text, debit numeric, credit numeric, balance numeric)
language sql stable security definer set search_path = '' as $$
  select g.date, v.number, v.kind, coalesce(g.narration, v.narration), g.debit, g.credit,
         sum(g.debit - g.credit) over (order by g.date, g.id rows unbounded preceding)
    from fin.gl_entry g
    join fin.voucher v on v.id = g.voucher_id
    join fin.payer p on p.party_id = g.party_id and p.id = p_payer and p.org_id = p_org
    join fin.settings s on s.org_id = g.org_id and s.receivable_account = g.account_id
   where g.org_id = p_org and fin._fee_read(p_org)
   order by g.date, g.id
$$;

-- A cashier's day: what the system expects, by mode.
create or replace function fin.fee_day_summary(p_org uuid, p_day date, p_cashier uuid default null)
returns table (mode text, receipts bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  select r.mode, count(*), sum(r.amount)
    from fin.fee_receipt r
   where r.org_id = p_org and r.receipt_date = p_day and r.status = 'posted' and fin._fee_collect(p_org)
     and r.cashier_id = case when fin._fee_all(p_org) then coalesce(p_cashier, auth.uid()) else auth.uid() end
   group by r.mode order by r.mode
$$;

revoke all on function fin.fee_defaulters(uuid, date, integer, text, integer, integer), fin.fee_ageing(uuid, date), fin.fee_receivable_check(uuid),
  fin.fee_collection(uuid, date, date, text, uuid), fin.fee_by_head(uuid, date, date), fin.fee_concessions(uuid, date, date),
  fin.fee_payer_statement(uuid, bigint), fin.fee_day_summary(uuid, date, uuid) from public, anon;
grant execute on function fin.fee_defaulters(uuid, date, integer, text, integer, integer), fin.fee_ageing(uuid, date), fin.fee_receivable_check(uuid),
  fin.fee_collection(uuid, date, date, text, uuid), fin.fee_by_head(uuid, date, date), fin.fee_concessions(uuid, date, date),
  fin.fee_payer_statement(uuid, bigint), fin.fee_day_summary(uuid, date, uuid) to authenticated, service_role;

commit;
