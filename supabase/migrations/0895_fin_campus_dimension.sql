-- 0895 Campus as a reporting dimension in Finance (owner, 9 Dec, hierarchy audit item 3).
--
-- One Finance org can keep the books of several campuses (core.link_fin_route 'school:<id>', 0580). Until now a fee posting
-- took its cost centre from the fee head (fin._link_cc, 0581/0670), so income per campus needed manual work.
--
-- Design (least disruptive): the campus is a SECOND dimension kept beside the voucher, not a cost centre.
--   fin.voucher_campus  voucher -> campus (public.school id). A side table, so the ledger is untouched: no change to
--                       fin.post_voucher, the append-only GL, frozen posted vouchers or the cost centres a fee head carries.
--                       Cost centres stay free for departments; a voucher can carry both.
--   Filled automatically:
--     * every GL insert (statement trigger fin._gl_campus_trg): the campus of the voucher it reverses, else the campus the money
--       link recorded (core.link_fin_voucher.school_id), else the campus of the student payers on it (fin.payer.campus_school_id,
--       0862) when they are all of one campus. Covers fee demands, fines, charges, waivers, refunds, receipts (Finance's own fee
--       engine) and any voucher with a campus student as its party.
--     * every money-link voucher (trigger on core.link_fin_voucher): the campus of the event (fees, Operations purchases from a
--       campus); a link reversal takes the campus of what it reverses.
--     * fin._fee_post_batch now posts one fee journal per campus (it used to mix up to 100 demands of any campus in one journal).
--   A voucher that mixes campuses gets no campus (shown as "No campus"); nothing is ever guessed.
-- Reports: fin.rpt_campus_summary (income, expense, surplus per campus), fin.rpt_pnl_campus and fin.rpt_ledger_campus (the same as
--   rpt_pnl / rpt_ledger with a campus filter; 0 = no campus), fin.campus_options (campuses these books keep), fin.fee_collection
--   by = 'campus'. apps/finance: Reports > By campus, a Campus filter on Profit and loss and the account ledger, Fee reports
--   Collection by campus.
-- Backfill: fin._voucher_campus_backfill() (set-based) for vouchers already posted.
-- Self-test: scripts/test-0895.sql. Idempotent. Needs 0580, 0862.
begin;

create table if not exists fin.voucher_campus (
  voucher_id bigint primary key,
  org_id     uuid not null,
  school_id  bigint not null,
  foreign key (org_id, voucher_id) references fin.voucher (org_id, id) on delete cascade
);
create index if not exists voucher_campus_org on fin.voucher_campus (org_id, school_id);
alter table fin.voucher_campus enable row level security;
revoke all on fin.voucher_campus from public, anon, authenticated;
grant select on fin.voucher_campus to service_role;

-- ------------------------------------------------------------ the campus of a voucher
create or replace function fin._voucher_campus_of(p_voucher bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select vc.school_id from fin.voucher v join fin.voucher_campus vc on vc.voucher_id = v.reverses_id where v.id = p_voucher),
    (select l.school_id from core.link_fin_voucher l where l.voucher_id = p_voucher and l.school_id is not null order by l.id limit 1),
    (select min(p.campus_school_id) from fin.payer p
      where p.party_id in (select g.party_id from fin.gl_entry g where g.voucher_id = p_voucher and g.party_id is not null
                           union select v.party_id from fin.voucher v where v.id = p_voucher and v.party_id is not null)
     having count(distinct p.campus_school_id) = 1 and count(*) = count(p.campus_school_id)))
$$;

create or replace function fin._gl_campus_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into fin.voucher_campus (voucher_id, org_id, school_id)
  select x.voucher_id, x.org_id, x.school
    from (select n.voucher_id, n.org_id, fin._voucher_campus_of(n.voucher_id) school
            from (select distinct nr.voucher_id, nr.org_id from new_rows nr) n
           where not exists (select 1 from fin.voucher_campus vc where vc.voucher_id = n.voucher_id)) x
   where x.school is not null
  on conflict (voucher_id) do nothing;
  return null;
exception when others then
  raise warning 'fin._gl_campus_trg: %', sqlerrm;   -- a reporting dimension never blocks a posting
  return null;
end $$;
drop trigger if exists zz_campus on fin.gl_entry;
create trigger zz_campus after insert on fin.gl_entry referencing new table as new_rows for each statement execute function fin._gl_campus_trg();

create or replace function fin._link_voucher_campus_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_s bigint := new.school_id;
begin
  if v_s is null and new.part like 'rev:%' then
    select vc.school_id into v_s from core.link_fin_voucher l join fin.voucher_campus vc on vc.voucher_id = l.voucher_id
     where l.org_id = new.org_id and l.link_key = new.link_key and l.source_kind = new.source_kind and l.source_id = new.source_id
       and l.part = substr(new.part, 5)
     limit 1;
  end if;
  if v_s is not null and exists (select 1 from fin.voucher v where v.id = new.voucher_id and v.org_id = new.org_id) then
    insert into fin.voucher_campus (voucher_id, org_id, school_id) values (new.voucher_id, new.org_id, v_s)
    on conflict (voucher_id) do update set school_id = excluded.school_id;
  end if;
  return null;
exception when others then
  raise warning 'fin._link_voucher_campus_trg: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_campus on core.link_fin_voucher;
create trigger zz_campus after insert on core.link_fin_voucher for each row execute function fin._link_voucher_campus_trg();

-- ------------------------------------------------------------ backfill (set-based; p_org null = every set of books)
create or replace function fin._voucher_campus_backfill(p_org uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
declare n int; t int := 0;
begin
  -- 1. what the money links recorded
  insert into fin.voucher_campus (voucher_id, org_id, school_id)
  select distinct on (l.voucher_id) l.voucher_id, l.org_id, l.school_id
    from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.org_id = l.org_id
   where l.school_id is not null and (p_org is null or l.org_id = p_org)
   order by l.voucher_id, l.id
  on conflict (voucher_id) do nothing;
  get diagnostics n = row_count; t := t + n;
  -- 2. link reversals take the campus of what they reverse
  insert into fin.voucher_campus (voucher_id, org_id, school_id)
  select distinct on (r.voucher_id) r.voucher_id, r.org_id, vc.school_id
    from core.link_fin_voucher r
    join core.link_fin_voucher l on l.org_id = r.org_id and l.link_key = r.link_key and l.source_kind = r.source_kind
                                and l.source_id = r.source_id and l.part = substr(r.part, 5)
    join fin.voucher_campus vc on vc.voucher_id = l.voucher_id
    join fin.voucher v on v.id = r.voucher_id and v.org_id = r.org_id
   where r.part like 'rev:%' and (p_org is null or r.org_id = p_org)
   order by r.voucher_id, r.id
  on conflict (voucher_id) do nothing;
  get diagnostics n = row_count; t := t + n;
  -- 3. vouchers whose student payers are all of one campus
  insert into fin.voucher_campus (voucher_id, org_id, school_id)
  select x.voucher_id, x.org_id, min(p.campus_school_id)
    from (select g.voucher_id, g.org_id, g.party_id from fin.gl_entry g where g.party_id is not null and (p_org is null or g.org_id = p_org)
          union
          select v.id, v.org_id, v.party_id from fin.voucher v where v.party_id is not null and (p_org is null or v.org_id = p_org)) x
    join fin.payer p on p.party_id = x.party_id
   where not exists (select 1 from fin.voucher_campus vc where vc.voucher_id = x.voucher_id)
   group by x.voucher_id, x.org_id
  having count(distinct p.campus_school_id) = 1 and count(*) = count(p.campus_school_id)
  on conflict (voucher_id) do nothing;
  get diagnostics n = row_count; t := t + n;
  -- 4. a voucher that reverses another (cancellations made as new vouchers)
  insert into fin.voucher_campus (voucher_id, org_id, school_id)
  select v.id, v.org_id, vc.school_id
    from fin.voucher v join fin.voucher_campus vc on vc.voucher_id = v.reverses_id
   where (p_org is null or v.org_id = p_org)
  on conflict (voucher_id) do nothing;
  get diagnostics n = row_count; t := t + n;
  return t;
end $$;

-- ------------------------------------------------------------ fee demand runs: one journal per campus
create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $p$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $p$;

select pg_temp._patch('fin._fee_post_batch(bigint, integer)',
  'select id, demand_date from fin.fee_demand where batch_id = p_batch and voucher_id is null and net > 0 order by id limit 100) c;',
  E'select dd.id, dd.demand_date from fin.fee_demand dd join fin.payer py on py.id = dd.payer_id   -- 0895: one campus per fee journal\n'
  || E'       where dd.batch_id = p_batch and dd.voucher_id is null and dd.net > 0\n'
  || E'         and py.campus_school_id is not distinct from (select py2.campus_school_id from fin.fee_demand d2 join fin.payer py2 on py2.id = d2.payer_id\n'
  || E'                                                        where d2.batch_id = p_batch and d2.voucher_id is null and d2.net > 0 order by d2.id limit 1)\n'
  || E'       order by dd.id limit 100) c;');

-- fee collection grouped by campus
select pg_temp._patch('fin.fee_collection(uuid, date, date, text, uuid)',
  E'\n  order by 1',
  E'\n  union all select coalesce(sc.name, ''No campus''), count(*), sum(rc.amount) from rc join fin.payer pa on pa.id = rc.payer_id\n'
  || E'              left join public.school sc on sc.id = pa.campus_school_id where p_by = ''campus'' group by 1\n'
  || E'  order by 1');

-- ------------------------------------------------------------ reports
-- The campuses these books keep: routed here, or seen on their payers or postings.
create or replace function fin.campus_options(p_org uuid) returns table (id bigint, name text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name from public.school s
   where fin.role(p_org) is not null
     and (s.id = any (fin._link_my_schools(p_org))
          or s.id in (select vc.school_id from fin.voucher_campus vc where vc.org_id = p_org)
          or s.id in (select p.campus_school_id from fin.payer p where p.org_id = p_org and p.campus_school_id is not null))
   order by s.name
$$;

create or replace function fin.rpt_campus_summary(p_org uuid, p_from date, p_to date)
returns table (school_id bigint, name text, income numeric, expense numeric, net numeric)
language sql stable security definer set search_path = '' as $$
  with ok as (select fin.role(p_org) is not null as allowed)
  select vc.school_id, coalesce(s.name, 'No campus'),
    coalesce(sum(g.credit - g.debit) filter (where a.root_type = 'income'), 0),
    coalesce(sum(g.debit - g.credit) filter (where a.root_type = 'expense'), 0),
    coalesce(sum(g.credit - g.debit), 0)
  from fin.gl_entry g
  join fin.account a on a.id = g.account_id
  left join fin.voucher_campus vc on vc.voucher_id = g.voucher_id
  left join public.school s on s.id = vc.school_id
  where g.org_id = p_org and (select allowed from ok) and a.root_type in ('income', 'expense') and not g.is_closing
    and g.date between p_from and p_to
  group by vc.school_id, s.name
  having sum(g.debit) + sum(g.credit) <> 0
  order by (vc.school_id is null), 2
$$;

-- Profit and loss for one campus (p_campus 0 = postings with no campus).
create or replace function fin.rpt_pnl_campus(p_org uuid, p_from date, p_to date, p_campus bigint, p_cc bigint default null, p_fund bigint default null,
                                              p_prev_from date default null, p_prev_to date default null)
returns table (account_id bigint, code text, name text, root_type text, parent_id bigint, group_code text, group_name text, amount numeric, prev_amount numeric)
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
  left join fin.voucher_campus vc on vc.voucher_id = g.voucher_id
  where g.org_id = p_org and a.root_type in ('income', 'expense') and not g.is_closing and (select allowed from ok)
    and (g.date between p_from and p_to or (p_prev_from is not null and g.date between p_prev_from and p_prev_to))
    and (p_cc is null or g.cost_centre_id = p_cc) and (p_fund is null or g.fund_id = p_fund)
    and (p_campus is null or coalesce(vc.school_id, 0) = p_campus)
  group by a.id, p.id
  having sum(g.debit) + sum(g.credit) <> 0
  order by a.root_type desc, a.code
$$;

-- The account ledger for one campus (same rows as fin.rpt_ledger, so a campus profit and loss figure opens a ledger that adds up).
create or replace function fin.rpt_ledger_campus(p_org uuid, p_from date, p_to date, p_campus bigint, p_account bigint default null, p_type text default null,
                                                 p_party bigint default null, p_cc bigint default null, p_fund bigint default null,
                                                 p_limit integer default 2000, p_offset integer default 0)
returns table (row_type text, account_id bigint, code text, name text, entry_id bigint, date date, voucher_id bigint, voucher_kind text,
               voucher_number text, party_name text, counter text, narration text, debit numeric, credit numeric, balance numeric, is_reversal boolean)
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
    left join fin.voucher_campus vc on vc.voucher_id = g.voucher_id
    where g.org_id = p_org and g.date <= p_to
      and (p_party is null or g.party_id = p_party) and (p_cc is null or g.cost_centre_id = p_cc) and (p_fund is null or g.fund_id = p_fund)
      and (p_campus is null or coalesce(vc.school_id, 0) = p_campus)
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

revoke all on function fin._voucher_campus_of(bigint), fin._gl_campus_trg(), fin._link_voucher_campus_trg(), fin._voucher_campus_backfill(uuid)
  from public, anon, authenticated;
revoke all on function fin.campus_options(uuid), fin.rpt_campus_summary(uuid, date, date),
  fin.rpt_pnl_campus(uuid, date, date, bigint, bigint, bigint, date, date),
  fin.rpt_ledger_campus(uuid, date, date, bigint, bigint, text, bigint, bigint, bigint, integer, integer) from public, anon;
grant execute on function fin.campus_options(uuid), fin.rpt_campus_summary(uuid, date, date),
  fin.rpt_pnl_campus(uuid, date, date, bigint, bigint, bigint, date, date),
  fin.rpt_ledger_campus(uuid, date, date, bigint, bigint, text, bigint, bigint, bigint, integer, integer) to authenticated;

-- existing postings
select fin._voucher_campus_backfill(null);

notify pgrst, 'reload schema';
commit;
