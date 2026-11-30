-- Eternity Finance, fixed assets and budgets (package F).
--
-- FIXED ASSETS
--   fin.asset_class   rates and lives are DATA the organisation edits (Companies Act Schedule II lives and the Income-tax
--                     block rates are seeded as starting values by fin.assets_setup: check them with your auditor).
--   fin.asset         register (cost, residual, date put to use, location, cost centre, fund, serial, source bill line).
--   Depreciation is "cumulative to the date, less what is already posted", capped at cost less residual, so twelve
--   monthly runs add up to the annual figure to the paisa. SLM = (cost - residual) x months used / (life x 12);
--   WDV = opening written-down value x rate x months used in the year / 12 (a part first year is pro rata by days).
--   fin.asset_depreciation_run posts ONE journal per run through fin.post_voucher (it can answer 'pending:<id>';
--   repeating the call after approval finishes it). fin.asset_dispose posts catch-up depreciation, removes cost and
--   accumulated depreciation, books proceeds and the gain or loss in one journal.
--   Reports: fin.rpt_asset_register (opening, depreciation, closing per asset), fin.rpt_tax_block (Income-tax block).
-- BUDGETS
--   fin.budget (FY, version, draft/approved/archived) with fin.budget_line (account x month x cost centre x fund).
--   fin.budget_set_annual phases a yearly figure over the 12 months to the paisa. fin.rpt_budget_vs_actual gives
--   budget, actual and variance by account, cost centre or fund; fin.budget_check is the posting-time warning.
--   (A hard stop on posting would mean editing fin.post_voucher, which belongs to the ledger core, so only a warning
--   function is offered here.)
-- Idempotent. Needs 0055, 0324, 0327, 0337.
begin;

-- ============================================================ helpers
create or replace function fin._dim(d date) returns int language sql immutable as $$
  select extract(day from (date_trunc('month', d) + interval '1 month' - interval '1 day'))::int
$$;

-- Months of use between two days, both inclusive: a part month counts by days (1 Apr to 30 Apr = 1, 16 Apr to 30 Apr = 0.5).
create or replace function fin._months_used(p_start date, p_asof date) returns numeric language sql immutable as $$
  select case
    when p_asof < p_start then 0::numeric
    when date_trunc('month', p_asof) = date_trunc('month', p_start) then (p_asof - p_start + 1)::numeric / fin._dim(p_start)
    else ((extract(year from p_asof)::int - extract(year from p_start)::int) * 12
          + extract(month from p_asof)::int - extract(month from p_start)::int - 1)::numeric
         + (fin._dim(p_start) - extract(day from p_start)::int + 1)::numeric / fin._dim(p_start)
         + extract(day from p_asof)::numeric / fin._dim(p_asof) end
$$;

-- Depreciation accumulated from the day put to use up to p_asof. Pure arithmetic; nothing is posted.
create or replace function fin._dep_cum(p_method text, p_cost numeric, p_resid numeric, p_rate numeric, p_life numeric,
                                        p_start date, p_asof date) returns numeric
language plpgsql immutable as $$
declare
  v_base numeric := greatest(p_cost - coalesce(p_resid, 0), 0);
  v_r numeric; v_wdv numeric := p_cost; v_cum numeric := 0;
  y int; fb date; fe date; ss date; se date; m numeric;
begin
  if p_start is null or p_asof < p_start or v_base = 0 then return 0; end if;
  if p_method = 'wdv' then
    v_r := coalesce(p_rate, case when p_life > 0 and p_resid > 0 then (1 - power(p_resid / p_cost, 1 / p_life)) * 100 end);
    if v_r is null or v_r <= 0 then return 0; end if;
    v_r := v_r / 100;
    y := extract(year from p_start)::int - case when extract(month from p_start) < 4 then 1 else 0 end;
    loop
      fb := make_date(y, 4, 1); fe := make_date(y + 1, 3, 31);
      exit when fb > p_asof;
      ss := greatest(p_start, fb); se := least(p_asof, fe);
      v_cum := v_cum + v_wdv * v_r * fin._months_used(ss, se) / 12;
      v_wdv := v_wdv - v_wdv * v_r * fin._months_used(ss, fe) / 12;
      y := y + 1;
    end loop;
    return least(v_base, round(v_cum, 2));
  end if;
  if coalesce(p_life, 0) <= 0 then return 0; end if;
  return least(v_base, round(v_base * fin._months_used(p_start, p_asof) / (p_life * 12), 2));
end $$;

-- An account of the organisation by code, created when missing (used for accounts the asset module needs).
create or replace function fin._ensure_account(p_org uuid, p_code text, p_name text, p_root text, p_type text, p_parent_code text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  select id into v_id from fin.account where org_id = p_org and code = p_code;
  if v_id is not null then return v_id; end if;
  insert into fin.account (org_id, code, name, root_type, account_type, is_group, parent_id)
  values (p_org, p_code, p_name, p_root, p_type, false, (select id from fin.account where org_id = p_org and code = p_parent_code))
  on conflict (org_id, code) do nothing;
  select id into v_id from fin.account where org_id = p_org and code = p_code;
  return v_id;
end $$;

-- ============================================================ fixed assets: tables
create table if not exists fin.asset_class (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null references core.organisation(id) on delete cascade,
  name               text not null check (char_length(btrim(name)) between 1 and 80),
  asset_account_id   bigint not null,                -- cost
  accum_account_id   bigint not null,                -- accumulated depreciation
  expense_account_id bigint not null,                -- depreciation expense
  method             text not null default 'slm' check (method in ('slm', 'wdv')),
  life_years         numeric(5,2) check (life_years is null or life_years > 0),
  residual_pct       numeric(5,2) not null default 5 check (residual_pct between 0 and 100),
  book_rate          numeric(6,3) check (book_rate is null or (book_rate > 0 and book_rate < 100)),   -- WDV % a year; blank = from life and residual
  tax_rate           numeric(5,2) check (tax_rate is null or (tax_rate >= 0 and tax_rate <= 100)),    -- Income-tax block rate %
  tax_block          text check (tax_block is null or char_length(tax_block) <= 80),
  note               text check (note is null or char_length(note) <= 300),
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id),
  foreign key (org_id, asset_account_id)   references fin.account (org_id, id),
  foreign key (org_id, accum_account_id)   references fin.account (org_id, id),
  foreign key (org_id, expense_account_id) references fin.account (org_id, id)
);

create table if not exists fin.asset (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  tag            text not null check (char_length(btrim(tag)) between 1 and 40),
  name           text not null check (char_length(btrim(name)) between 1 and 160),
  class_id       bigint not null,
  cost           numeric(15,2) not null check (cost > 0),
  residual       numeric(15,2) not null default 0 check (residual >= 0),
  purchase_date  date,
  in_use_from    date not null,                      -- depreciation starts here
  method         text check (method is null or method in ('slm', 'wdv')),   -- blank = the class
  life_years     numeric(5,2) check (life_years is null or life_years > 0),
  book_rate      numeric(6,3) check (book_rate is null or (book_rate > 0 and book_rate < 100)),
  opening_accum  numeric(15,2) not null default 0 check (opening_accum >= 0),   -- depreciation already in the books when the asset was entered
  cost_centre_id bigint,
  fund_id        bigint,
  location       text check (location is null or char_length(location) <= 120),
  serial_no      text check (serial_no is null or char_length(serial_no) <= 80),
  party_id       bigint,
  source_item_id bigint,                              -- the purchase bill line this was capitalised from
  status         text not null default 'active' check (status in ('active', 'disposed')),
  disposed_on    date,
  verified_on    date,
  verified_note  text check (verified_note is null or char_length(verified_note) <= 200),
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  unique (org_id, tag),
  unique (org_id, id),
  check (residual <= cost),
  check (opening_accum <= cost - residual),
  foreign key (org_id, class_id) references fin.asset_class (org_id, id),
  foreign key (org_id, cost_centre_id) references fin.cost_centre (org_id, id),
  foreign key (org_id, fund_id) references fin.fund (org_id, id),
  foreign key (org_id, party_id) references fin.party (org_id, id)
);
create index if not exists asset_class_ix on fin.asset (org_id, class_id);
create index if not exists asset_source_item on fin.asset (source_item_id) where source_item_id is not null;

create table if not exists fin.asset_run (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  as_of      date not null,
  kind       text not null default 'monthly' check (kind in ('monthly', 'annual')),
  status     text not null default 'draft' check (status in ('draft', 'posted', 'cancelled')),
  voucher_id bigint,
  total      numeric(15,2) not null default 0,
  assets     integer not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  posted_at  timestamptz,
  unique (org_id, id)
);
create unique index if not exists asset_run_once on fin.asset_run (org_id, as_of) where status <> 'cancelled';

create table if not exists fin.asset_disposal (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null references core.organisation(id) on delete cascade,
  asset_id           bigint not null,
  date               date not null,
  proceeds           numeric(15,2) not null default 0 check (proceeds >= 0),
  proceeds_account_id bigint,
  catchup            numeric(15,2) not null default 0,
  wdv                numeric(15,2),
  gain_loss          numeric(15,2),                   -- positive = gain, negative = loss
  narration          text check (narration is null or char_length(narration) <= 300),
  status             text not null default 'draft' check (status in ('draft', 'posted', 'cancelled')),
  voucher_id         bigint,
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, asset_id) references fin.asset (org_id, id)
);
create unique index if not exists asset_disposal_once on fin.asset_disposal (asset_id) where status <> 'cancelled';

create table if not exists fin.asset_dep (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  asset_id    bigint not null,
  run_id      bigint,
  disposal_id bigint,
  amount      numeric(15,2) not null check (amount > 0),
  upto        date not null,
  foreign key (org_id, asset_id) references fin.asset (org_id, id),
  foreign key (org_id, run_id) references fin.asset_run (org_id, id) on delete cascade,
  foreign key (org_id, disposal_id) references fin.asset_disposal (org_id, id) on delete cascade,
  check ((run_id is null) <> (disposal_id is null))
);
create index if not exists asset_dep_asset on fin.asset_dep (asset_id);
create index if not exists asset_dep_run on fin.asset_dep (run_id) where run_id is not null;

-- depreciation that counts: its run or disposal is posted
create or replace view fin.v_asset_dep as
select d.id, d.org_id, d.asset_id, d.amount, d.upto
from fin.asset_dep d
left join fin.asset_run r on r.id = d.run_id
left join fin.asset_disposal x on x.id = d.disposal_id
where r.status = 'posted' or x.status = 'posted';

-- ------------------------------------------------------------ asset checks
create or replace function fin._asset_check() returns trigger language plpgsql security definer set search_path = '' as $$
declare it record; v_other numeric;
begin
  if tg_op = 'UPDATE' and (new.cost, new.class_id, new.in_use_from, new.method, new.life_years, new.book_rate, new.opening_accum, new.residual)
       is distinct from (old.cost, old.class_id, old.in_use_from, old.method, old.life_years, old.book_rate, old.opening_accum, old.residual)
     and (exists (select 1 from fin.v_asset_dep d where d.asset_id = old.id) or old.status = 'disposed') then
    raise exception 'Depreciation is already posted on this asset; cost, class, dates and rates can no longer change';
  end if;
  if tg_op = 'UPDATE' and old.status = 'disposed' and new.status <> 'disposed' then raise exception 'A disposed asset cannot be brought back'; end if;
  if new.source_item_id is not null then
    select i.org_id, i.account_id, i.amount, v.status, v.kind into it
      from fin.voucher_item i join fin.voucher v on v.id = i.voucher_id where i.id = new.source_item_id;
    if it.org_id is distinct from new.org_id or it.status is distinct from 'posted' or it.kind <> 'purchase_bill' then
      raise exception 'Choose a line of a posted purchase bill';
    end if;
    select coalesce(sum(cost), 0) into v_other from fin.asset where source_item_id = new.source_item_id and id is distinct from new.id;
    if v_other + new.cost > it.amount then raise exception 'The bill line is only %; assets already carry %', it.amount, v_other; end if;
  end if;
  return new;
end $$;
drop trigger if exists asset_check on fin.asset;
create trigger asset_check before insert or update on fin.asset for each row execute function fin._asset_check();

-- ------------------------------------------------------------ starter classes
create or replace function fin.assets_setup(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_acc bigint; v_exp bigint; r record;
begin
  if not fin.can_write(p_org) then raise exception 'Not allowed'; end if;
  perform fin._ensure_account(p_org, '1250', 'Office equipment', 'asset', 'fixed_asset', '1200');
  v_acc := fin._ensure_account(p_org, '1290', 'Accumulated depreciation', 'asset', 'fixed_asset', '1200');
  v_exp := fin._ensure_account(p_org, '5300', 'Depreciation', 'expense', null, '5000');
  perform fin._ensure_account(p_org, '4950', 'Profit on sale of assets', 'income', null, '4000');
  perform fin._ensure_account(p_org, '5310', 'Loss on sale of assets', 'expense', null, '5000');
  -- starting values only: lives follow Schedule II of the Companies Act 2013, block rates the Income-tax Rules. Edit freely.
  for r in select * from (values
      ('Buildings', '1210', 60, 10, 'Buildings'), ('Furniture and fixtures', '1220', 10, 10, 'Furniture'),
      ('Computers and IT', '1230', 3, 40, 'Computers'), ('Vehicles', '1240', 8, 15, 'Motor cars'),
      ('Office equipment', '1250', 5, 15, 'Plant and machinery')) t(name, code, life, tax, block) loop
    insert into fin.asset_class (org_id, name, asset_account_id, accum_account_id, expense_account_id, method, life_years, residual_pct, tax_rate, tax_block, note)
    select p_org, r.name, a.id, v_acc, v_exp, 'slm', r.life, 5, r.tax, r.block, 'Starting values: check with your auditor'
    from fin.account a where a.org_id = p_org and a.code = r.code
    on conflict (org_id, name) do nothing;
  end loop;
end $$;

-- ------------------------------------------------------------ depreciation run
-- Posts depreciation up to the month end (monthly) or the financial year end (annual) containing p_asof.
-- Result: the voucher number, 'pending:<approval id>' (repeat the call after approval), or 'none' (nothing to depreciate).
create or replace function fin.asset_depreciation_run(p_org uuid, p_asof date, p_kind text default 'monthly') returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_asof date; v_run fin.asset_run; v_vid bigint; v_total numeric(15,2); v_n int; v_lines int; v_res text;
begin
  if not fin.can_write(p_org) then raise exception 'You cannot post in these books'; end if;
  if p_kind not in ('monthly', 'annual') then raise exception 'Unknown run kind'; end if;
  if p_asof is null then raise exception 'Choose the month'; end if;
  v_asof := case when p_kind = 'annual'
                 then make_date(extract(year from p_asof)::int + case when extract(month from p_asof) >= 4 then 1 else 0 end, 3, 31)
                 else (date_trunc('month', p_asof) + interval '1 month' - interval '1 day')::date end;
  if v_asof > (date_trunc('month', fin.today()) + interval '1 month' - interval '1 day')::date and p_kind = 'monthly' then
    raise exception 'Depreciation cannot be run for a future month';
  end if;

  select * into v_run from fin.asset_run where org_id = p_org and as_of = v_asof and status <> 'cancelled' for update;
  if found then
    if v_run.status = 'posted' then raise exception 'Depreciation to % is already posted', v_asof; end if;
    v_vid := v_run.voucher_id;                                   -- waiting for approval: try again
  else
    if exists (select 1 from fin.asset_run where org_id = p_org and status = 'posted' and as_of >= v_asof) then
      raise exception 'Depreciation is already posted up to a later date';
    end if;
    if exists (select 1 from fin.asset_run where org_id = p_org and status = 'draft') then
      raise exception 'Another depreciation run is waiting for approval; finish or cancel it first';
    end if;
    insert into fin.asset_run (org_id, as_of, kind) values (p_org, v_asof, p_kind) returning * into v_run;
    perform set_config('fin.quiet', 'on', true);
    insert into fin.asset_dep (org_id, asset_id, run_id, amount, upto)
    select p_org, x.id, v_run.id, x.cum - x.posted, v_asof
    from (
      select s.id,
             fin._dep_cum(coalesce(s.method, c.method), s.cost, s.residual, coalesce(s.book_rate, c.book_rate), coalesce(s.life_years, c.life_years), s.in_use_from, v_asof) cum,
             s.opening_accum + coalesce(ps.amt, 0) posted
      from fin.asset s
      join fin.asset_class c on c.id = s.class_id
      left join (select asset_id, sum(amount) amt from fin.v_asset_dep where org_id = p_org group by asset_id) ps on ps.asset_id = s.id
      where s.org_id = p_org and s.status = 'active' and s.in_use_from <= v_asof
    ) x
    where x.cum - x.posted > 0;
    perform set_config('fin.quiet', '', true);
    select coalesce(sum(amount), 0), count(*) into v_total, v_n from fin.asset_dep where run_id = v_run.id;
    if v_n = 0 then
      delete from fin.asset_run where id = v_run.id;
      return 'none';
    end if;
    -- one journal: expense per account / cost centre / fund on the debit side, accumulated depreciation on the credit side
    insert into fin.voucher (org_id, kind, date, reference, narration)
    values (p_org, 'journal', v_asof, 'DEP/' || to_char(v_asof, 'YYYYMMDD'), 'Depreciation to ' || to_char(v_asof, 'DD Mon YYYY'))
    returning id into v_vid;
    with dr as (
      select c.expense_account_id acc, s.cost_centre_id cc, s.fund_id fd, sum(d.amount) amt
      from fin.asset_dep d join fin.asset s on s.id = d.asset_id join fin.asset_class c on c.id = s.class_id
      where d.run_id = v_run.id group by 1, 2, 3
    ), cr as (
      select c.accum_account_id acc, null::bigint cc, null::bigint fd, sum(d.amount) amt
      from fin.asset_dep d join fin.asset s on s.id = d.asset_id join fin.asset_class c on c.id = s.class_id
      where d.run_id = v_run.id group by 1
    ), l as (
      select acc, cc, fd, amt, 0::numeric c from dr union all select acc, cc, fd, 0, amt from cr
    )
    insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, cost_centre_id, fund_id, memo)
    select p_org, v_vid, row_number() over (order by c, acc, cc, fd)::smallint, acc, amt, c, cc, fd, 'Depreciation'
    from l where true;
    select count(*) into v_lines from fin.journal_line where voucher_id = v_vid;
    if v_lines > 200 then raise exception 'Too many cost centre and fund combinations for one journal (%); run by smaller groups', v_lines; end if;
    update fin.asset_run set voucher_id = v_vid, total = v_total, assets = v_n where id = v_run.id;
  end if;

  v_res := fin.post_voucher(v_vid);
  if v_res like 'pending:%' then return v_res; end if;
  update fin.asset_run set status = 'posted', posted_at = now() where id = v_run.id;
  perform fin._log(p_org, 'batch', 'added', 'asset_run', v_run.id::text, 'Depreciation to ' || v_asof, null, null, null,
                   jsonb_build_object('assets', (select assets from fin.asset_run where id = v_run.id), 'total', (select total from fin.asset_run where id = v_run.id), 'voucher', v_res));
  return v_res;
end $$;

-- Undo the latest posted (or waiting) run.
create or replace function fin.asset_run_cancel(p_run bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r fin.asset_run;
begin
  select * into r from fin.asset_run where id = p_run for update;
  if not found then raise exception 'Run not found'; end if;
  if not fin.can_write(r.org_id) then raise exception 'Not allowed'; end if;
  if r.status = 'cancelled' then raise exception 'Already cancelled'; end if;
  if exists (select 1 from fin.asset_run x where x.org_id = r.org_id and x.status <> 'cancelled' and x.as_of > r.as_of) then
    raise exception 'Cancel the later depreciation runs first';
  end if;
  if exists (select 1 from fin.asset_disposal x where x.org_id = r.org_id and x.status = 'posted' and x.date <= r.as_of
             and x.asset_id in (select asset_id from fin.asset_dep where run_id = r.id)) then
    raise exception 'An asset in this run has since been disposed of';
  end if;
  if r.status = 'posted' then
    perform fin.cancel_voucher(r.voucher_id);
  elsif r.voucher_id is not null then
    perform set_config('fin.internal', '1', true);
    delete from fin.journal_line where voucher_id = r.voucher_id;
    delete from fin.voucher where id = r.voucher_id and status = 'draft';
    perform set_config('fin.internal', '', true);
    update fin.asset_run set voucher_id = null where id = r.id;
  end if;
  update fin.asset_run set status = 'cancelled' where id = r.id;
end $$;

-- ------------------------------------------------------------ disposal
create or replace function fin.asset_dispose(p_asset bigint, p_date date, p_proceeds numeric, p_account bigint, p_narration text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  a fin.asset; c fin.asset_class; d fin.asset_disposal;
  v_posted numeric(15,2); v_cum numeric(15,2); v_catch numeric(15,2); v_wdv numeric(15,2); v_gl numeric(15,2);
  v_vid bigint; v_gain bigint; v_loss bigint; n smallint := 0; v_res text; v_p numeric(15,2) := coalesce(p_proceeds, 0);
begin
  select * into a from fin.asset where id = p_asset for update;
  if not found then raise exception 'Asset not found'; end if;
  if not fin.can_write(a.org_id) then raise exception 'You cannot post in these books'; end if;
  select * into c from fin.asset_class where id = a.class_id;
  select * into d from fin.asset_disposal where asset_id = a.id and status <> 'cancelled' for update;
  if found then
    if d.status = 'posted' then raise exception 'This asset is already disposed of'; end if;
    v_vid := d.voucher_id;                                             -- waiting for approval: try again
  else
    if a.status <> 'active' then raise exception 'This asset is already disposed of'; end if;
    if p_date is null or p_date < a.in_use_from then raise exception 'The disposal date is before the asset was put to use'; end if;
    if v_p < 0 then raise exception 'Proceeds cannot be negative'; end if;
    if v_p > 0 and (p_account is null or not fin.postable(a.org_id, p_account)) then raise exception 'Choose the bank, cash or receivable account that gets the proceeds'; end if;
    select coalesce(sum(amount), 0) into v_posted from fin.v_asset_dep where asset_id = a.id;
    if exists (select 1 from fin.v_asset_dep where asset_id = a.id and upto > p_date) then
      raise exception 'Depreciation is already posted beyond this date; dispose on or after the last depreciation date';
    end if;
    v_posted := v_posted + a.opening_accum;
    v_cum := fin._dep_cum(coalesce(a.method, c.method), a.cost, a.residual, coalesce(a.book_rate, c.book_rate), coalesce(a.life_years, c.life_years), a.in_use_from, p_date);
    v_catch := greatest(v_cum - v_posted, 0);
    v_wdv := a.cost - v_posted - v_catch;
    v_gl := v_p - v_wdv;
    v_gain := fin._ensure_account(a.org_id, '4950', 'Profit on sale of assets', 'income', null, '4000');
    v_loss := fin._ensure_account(a.org_id, '5310', 'Loss on sale of assets', 'expense', null, '5000');
    insert into fin.asset_disposal (org_id, asset_id, date, proceeds, proceeds_account_id, catchup, wdv, gain_loss, narration)
    values (a.org_id, a.id, p_date, v_p, case when v_p > 0 then p_account end, v_catch, v_wdv, v_gl, left(p_narration, 300))
    returning * into d;
    if v_catch > 0 then insert into fin.asset_dep (org_id, asset_id, disposal_id, amount, upto) values (a.org_id, a.id, d.id, v_catch, p_date); end if;

    insert into fin.voucher (org_id, kind, date, reference, narration, cost_centre_id, fund_id)
    values (a.org_id, 'journal', p_date, 'DISP/' || left(a.tag, 30), coalesce(p_narration, 'Disposal of ' || a.tag || ' ' || a.name), a.cost_centre_id, a.fund_id)
    returning id into v_vid;
    if v_catch > 0 then
      n := n + 1; insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, cost_centre_id, fund_id, memo)
        values (a.org_id, v_vid, n, c.expense_account_id, v_catch, 0, a.cost_centre_id, a.fund_id, 'Depreciation to date of disposal');
    end if;
    if v_posted > 0 then
      n := n + 1; insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo)
        values (a.org_id, v_vid, n, c.accum_account_id, v_posted, 0, 'Accumulated depreciation removed');
    end if;
    if v_p > 0 then
      n := n + 1; insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo)
        values (a.org_id, v_vid, n, p_account, v_p, 0, 'Sale proceeds');
    end if;
    n := n + 1; insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo)
      values (a.org_id, v_vid, n, c.asset_account_id, 0, a.cost, 'Cost removed');
    if v_gl > 0 then
      n := n + 1; insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo) values (a.org_id, v_vid, n, v_gain, 0, v_gl, 'Profit on sale');
    elsif v_gl < 0 then
      n := n + 1; insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo) values (a.org_id, v_vid, n, v_loss, -v_gl, 0, 'Loss on sale');
    end if;
    update fin.asset_disposal set voucher_id = v_vid where id = d.id;
  end if;

  v_res := fin.post_voucher(v_vid);
  if v_res like 'pending:%' then return v_res; end if;
  update fin.asset_disposal set status = 'posted' where id = d.id;
  update fin.asset set status = 'disposed', disposed_on = d.date where id = a.id;
  return v_res;
end $$;

-- ------------------------------------------------------------ reports
-- Register: cost, depreciation brought forward, for the period, accumulated and written-down value at p_to.
create or replace function fin.rpt_asset_register(p_org uuid, p_from date, p_to date, p_class bigint default null)
returns table (asset_id bigint, tag text, name text, class_name text, location text, serial_no text, in_use_from date, cost numeric,
               opening_accum numeric, dep_period numeric, closing_accum numeric, wdv numeric, status text, disposed_on date,
               cost_centre text, fund text, verified_on date)
language sql stable security definer set search_path = '' as $$
  select s.id, s.tag, s.name, c.name, s.location, s.serial_no, s.in_use_from, s.cost,
    s.opening_accum + coalesce(sum(d.amount) filter (where d.upto < p_from), 0),
    coalesce(sum(d.amount) filter (where d.upto between p_from and p_to), 0),
    s.opening_accum + coalesce(sum(d.amount) filter (where d.upto <= p_to), 0),
    s.cost - s.opening_accum - coalesce(sum(d.amount) filter (where d.upto <= p_to), 0),
    case when s.status = 'disposed' and s.disposed_on <= p_to then 'disposed' else 'active' end, s.disposed_on,
    cc.name, f.name, s.verified_on
  from fin.asset s
  join fin.asset_class c on c.id = s.class_id
  left join fin.v_asset_dep d on d.asset_id = s.id
  left join fin.cost_centre cc on cc.id = s.cost_centre_id
  left join fin.fund f on f.id = s.fund_id
  where s.org_id = p_org and fin.role(p_org) is not null and s.in_use_from <= p_to
    and (s.disposed_on is null or s.disposed_on >= p_from) and (p_class is null or s.class_id = p_class)
  group by s.id, c.id, cc.id, f.id
  order by c.name, s.tag
$$;

-- Income-tax block schedule for a financial year (e.g. '2026-27'). Block rate on the opening written-down value,
-- half rate in the first year when the asset was used for fewer than 180 days; assets sold before the year start are left out,
-- assets sold in the year show their sale amount and take no depreciation. A working for the auditor, not a filed return.
create or replace function fin.rpt_tax_block(p_org uuid, p_fy text)
returns table (class_id bigint, class_name text, tax_block text, rate numeric, opening_wdv numeric, additions_full numeric, additions_half numeric,
               sales numeric, depreciation numeric, closing_wdv numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_y int; v_start date; v_end date;
begin
  if fin.role(p_org) is null then return; end if;
  if p_fy !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Financial year looks like 2026-27'; end if;
  v_y := substr(p_fy, 1, 4)::int; v_start := make_date(v_y, 4, 1); v_end := make_date(v_y + 1, 3, 31);
  return query
  with recursive a as (
    select s.id, s.class_id, coalesce(c.tax_rate, 0) / 100 r, s.cost, s.in_use_from, s.disposed_on, s.status,
           extract(year from s.in_use_from)::int - case when extract(month from s.in_use_from) < 4 then 1 else 0 end y0,
           (make_date(extract(year from s.in_use_from)::int + case when extract(month from s.in_use_from) >= 4 then 1 else 0 end, 3, 31) - s.in_use_from + 1) days0,
           coalesce(
             (select sum(x.proceeds) from fin.asset_disposal x where x.asset_id = s.id and x.status = 'posted' and x.date between v_start and v_end), 0) sale
    from fin.asset s join fin.asset_class c on c.id = s.class_id
    where s.org_id = p_org and s.in_use_from <= v_end and (s.disposed_on is null or s.disposed_on >= v_start)
  ), steps as (
    select a.id, a.y0 y, a.cost::numeric wdv_open, (case when a.days0 < 180 then 0.5 else 1 end)::numeric f from a where a.y0 <= v_y
    union all
    select st.id, st.y + 1, st.wdv_open - st.wdv_open * a.r * st.f, 1::numeric
    from steps st join a on a.id = st.id where st.y < v_y
  ), at_year as (
    select st.id, st.wdv_open, st.f from steps st where st.y = v_y
  )
  select t.*, t.opening_wdv + t.additions_full + t.additions_half - t.sales - t.depreciation from (
  select c.id class_id, c.name class_name, c.tax_block, coalesce(c.tax_rate, 0) rate,
    round(coalesce(sum(case when a.y0 < v_y then y.wdv_open end), 0), 2) opening_wdv,
    round(coalesce(sum(case when a.y0 = v_y and a.days0 >= 180 then a.cost end), 0), 2) additions_full,
    round(coalesce(sum(case when a.y0 = v_y and a.days0 < 180 then a.cost end), 0), 2) additions_half,
    round(coalesce(sum(a.sale), 0), 2) sales,
    round(coalesce(sum(case when a.disposed_on between v_start and v_end then 0 else y.wdv_open * a.r * y.f end), 0), 2) depreciation
  from a join at_year y on y.id = a.id join fin.asset_class c on c.id = a.class_id
  group by c.id) t order by t.class_name;
end $$;

-- ============================================================ budgets
create table if not exists fin.budget (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  fy          text not null check (fy ~ '^[0-9]{4}-[0-9]{2}$'),
  version     integer not null default 1 check (version > 0),
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  status      text not null default 'draft' check (status in ('draft', 'approved', 'archived')),
  note        text check (note is null or char_length(note) <= 500),
  approved_by uuid, approved_at timestamptz,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, fy, version)
);
create unique index if not exists budget_one_approved on fin.budget (org_id, fy) where status = 'approved';

create table if not exists fin.budget_line (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  budget_id      bigint not null,
  account_id     bigint not null,
  cost_centre_id bigint,
  fund_id        bigint,
  month          date not null check (month = date_trunc('month', month)::date),
  amount         numeric(15,2) not null check (amount >= 0),
  foreign key (org_id, budget_id) references fin.budget (org_id, id) on delete cascade,
  foreign key (org_id, account_id) references fin.account (org_id, id),
  foreign key (org_id, cost_centre_id) references fin.cost_centre (org_id, id),
  foreign key (org_id, fund_id) references fin.fund (org_id, id)
);
create unique index if not exists budget_line_key on fin.budget_line (budget_id, account_id, coalesce(cost_centre_id, 0), coalesce(fund_id, 0), month);
create index if not exists budget_line_account on fin.budget_line (org_id, account_id, month);

-- an approved or archived budget is frozen; copy it to a new version to change it
create or replace function fin._budget_line_frozen() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text; v_id bigint;
begin
  if current_setting('fin.internal', true) = '1' then return case when tg_op = 'DELETE' then old else new end; end if;
  v_id := case when tg_op = 'DELETE' then old.budget_id else new.budget_id end;
  select status into v_status from fin.budget where id = v_id;
  if v_status is not null and v_status <> 'draft' then raise exception 'An approved budget cannot be changed; make a new version'; end if;
  if tg_op <> 'DELETE' and (select fy from fin.budget where id = new.budget_id) is distinct from fin.fy(new.month) then
    raise exception 'The month is outside the budget''s financial year';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists budget_line_frozen on fin.budget_line;
create trigger budget_line_frozen before insert or update or delete on fin.budget_line for each row execute function fin._budget_line_frozen();

-- Sets one account/cost centre/fund line for a whole year: even over 12 months, or by weights (12 numbers, April first).
-- The last month takes the remainder, so the months add up to the annual figure exactly.
create or replace function fin.budget_set_annual(p_budget bigint, p_account bigint, p_cc bigint, p_fund bigint, p_annual numeric, p_weights numeric[] default null)
returns void language plpgsql security definer set search_path = '' as $$
declare b fin.budget; w numeric[]; v_sum numeric; v_start date; i int; v_amt numeric(15,2); v_run numeric(15,2) := 0;
begin
  select * into b from fin.budget where id = p_budget for update;
  if not found then raise exception 'Budget not found'; end if;
  if not fin.can_write(b.org_id) then raise exception 'Not allowed'; end if;
  if b.status <> 'draft' then raise exception 'An approved budget cannot be changed; make a new version'; end if;
  if p_annual is null or p_annual < 0 then raise exception 'Enter the yearly amount'; end if;
  w := coalesce(p_weights, array_fill(1::numeric, array[12]));
  if array_length(w, 1) is distinct from 12 or exists (select 1 from unnest(w) x where x < 0) then raise exception 'Give 12 monthly weights, April first'; end if;
  select sum(x) into v_sum from unnest(w) x;
  if v_sum = 0 then raise exception 'The weights add up to zero'; end if;
  v_start := fin.fy_start(b.fy);
  delete from fin.budget_line where budget_id = b.id and account_id = p_account and cost_centre_id is not distinct from p_cc and fund_id is not distinct from p_fund;
  for i in 1..12 loop
    v_amt := case when i = 12 then round(p_annual, 2) - v_run else round(p_annual * w[i] / v_sum, 2) end;
    v_run := v_run + v_amt;
    if v_amt > 0 then
      insert into fin.budget_line (org_id, budget_id, account_id, cost_centre_id, fund_id, month, amount)
      values (b.org_id, b.id, p_account, p_cc, p_fund, (v_start + make_interval(months => i - 1))::date, v_amt);
    end if;
  end loop;
end $$;

create or replace function fin.budget_copy(p_budget bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b fin.budget; v_new bigint;
begin
  select * into b from fin.budget where id = p_budget;
  if not found or not fin.can_write(b.org_id) then raise exception 'Not allowed'; end if;
  insert into fin.budget (org_id, fy, version, name, note)
  values (b.org_id, b.fy, (select max(version) + 1 from fin.budget where org_id = b.org_id and fy = b.fy), b.name, b.note) returning id into v_new;
  insert into fin.budget_line (org_id, budget_id, account_id, cost_centre_id, fund_id, month, amount)
  select org_id, v_new, account_id, cost_centre_id, fund_id, month, amount from fin.budget_line where budget_id = b.id;
  return v_new;
end $$;

-- Approving makes this the budget in force for its year and archives the one before.
create or replace function fin.budget_approve(p_budget bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b fin.budget;
begin
  select * into b from fin.budget where id = p_budget for update;
  if not found then raise exception 'Budget not found'; end if;
  if not fin.has_role(b.org_id, 'finance_head') then raise exception 'Only the finance head can approve a budget'; end if;
  if b.status <> 'draft' then raise exception 'Only a draft can be approved'; end if;
  if not exists (select 1 from fin.budget_line where budget_id = b.id) then raise exception 'The budget has no lines'; end if;
  update fin.budget set status = 'archived' where org_id = b.org_id and fy = b.fy and status = 'approved';
  update fin.budget set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = b.id;
end $$;

-- Budget against actual. p_dim: 'account', 'cost_centre' or 'fund'. Income and expense accounts only for cost centre and fund.
-- variance: positive is favourable (less spent than budget, or more income than budget). Closing entries are left out.
create or replace function fin.rpt_budget_vs_actual(p_org uuid, p_budget bigint, p_from date, p_to date, p_dim text default 'account')
returns table (key_id bigint, code text, name text, root_type text, budget numeric, actual numeric, variance numeric, pct numeric)
language sql stable security definer set search_path = '' as $$
  with ok as (select fin.role(p_org) is not null and exists (select 1 from fin.budget where id = p_budget and org_id = p_org) as allowed),
  bl as (
    select case p_dim when 'cost_centre' then l.cost_centre_id when 'fund' then l.fund_id else l.account_id end k, a.root_type rt, sum(l.amount) amt
    from fin.budget_line l join fin.account a on a.id = l.account_id
    where l.budget_id = p_budget and (select allowed from ok) and l.month between date_trunc('month', p_from)::date and p_to
      and (p_dim = 'account' or a.root_type in ('income', 'expense'))
    group by 1, 2
  ), ac as (
    select case p_dim when 'cost_centre' then g.cost_centre_id when 'fund' then g.fund_id else g.account_id end k, a.root_type rt,
           sum(case when a.root_type in ('income', 'liability', 'equity') then g.credit - g.debit else g.debit - g.credit end) amt
    from fin.gl_entry g join fin.account a on a.id = g.account_id
    where g.org_id = p_org and (select allowed from ok) and g.date between p_from and p_to and not g.is_closing
      and (p_dim = 'account' or a.root_type in ('income', 'expense'))
      and (p_dim = 'account' and exists (select 1 from fin.budget_line l where l.budget_id = p_budget and l.account_id = g.account_id)
           or p_dim <> 'account')
    group by 1, 2
  ), j as (
    select coalesce(bl.k, ac.k) k, coalesce(bl.rt, ac.rt) rt, coalesce(bl.amt, 0) b, coalesce(ac.amt, 0) a
    from bl full join ac on ac.k is not distinct from bl.k and ac.rt = bl.rt
  )
  select j.k,
    case p_dim when 'cost_centre' then cc.code when 'fund' then f.code else a.code end,
    coalesce(case p_dim when 'cost_centre' then cc.name when 'fund' then f.name else a.name end, 'Not tagged'),
    j.rt, j.b, j.a,
    case when j.rt = 'income' then j.a - j.b else j.b - j.a end,
    case when j.b = 0 then null else round(100 * j.a / j.b, 1) end
  from j
  left join fin.account a on p_dim = 'account' and a.id = j.k
  left join fin.cost_centre cc on p_dim = 'cost_centre' and cc.id = j.k
  left join fin.fund f on p_dim = 'fund' and f.id = j.k
  where j.b <> 0 or j.a <> 0
  order by j.rt desc, 2 nulls last
$$;

-- Posting-time warning: would this amount take the account past its budget for the year? (the approved budget; the
-- cost centre's own lines when it has some, else the account's)
create or replace function fin.budget_check(p_org uuid, p_account bigint, p_date date, p_amount numeric, p_cc bigint default null, p_fund bigint default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_b bigint; v_budget numeric; v_actual numeric; v_scope_cc bigint := p_cc; v_start date := fin.fy_start(fin.fy(p_date)); v_rt text;
begin
  if fin.role(p_org) is null then return null; end if;
  select id into v_b from fin.budget where org_id = p_org and fy = fin.fy(p_date) and status = 'approved';
  if v_b is null then return jsonb_build_object('has_budget', false); end if;
  if v_scope_cc is not null and not exists (select 1 from fin.budget_line where budget_id = v_b and account_id = p_account and cost_centre_id = v_scope_cc) then v_scope_cc := null; end if;
  select root_type into v_rt from fin.account where id = p_account and org_id = p_org;
  select coalesce(sum(amount), 0) into v_budget from fin.budget_line
   where budget_id = v_b and account_id = p_account and (v_scope_cc is null or cost_centre_id = v_scope_cc) and (p_fund is null or fund_id is not distinct from p_fund or fund_id is null) and month <= date_trunc('month', p_date)::date;
  if v_budget = 0 and not exists (select 1 from fin.budget_line where budget_id = v_b and account_id = p_account) then return jsonb_build_object('has_budget', false); end if;
  select coalesce(sum(case when v_rt in ('income', 'liability', 'equity') then g.credit - g.debit else g.debit - g.credit end), 0) into v_actual
    from fin.gl_entry g where g.org_id = p_org and g.account_id = p_account and g.date between v_start and p_date and not g.is_closing
     and (v_scope_cc is null or g.cost_centre_id = v_scope_cc);
  return jsonb_build_object('has_budget', true, 'budget_to_date', v_budget, 'actual', v_actual, 'after', v_actual + coalesce(p_amount, 0),
                            'over', (v_actual + coalesce(p_amount, 0)) > v_budget and v_rt = 'expense');
end $$;

-- ============================================================ row security, audit, grants
alter table fin.asset_class    enable row level security;
alter table fin.asset          enable row level security;
alter table fin.asset_run      enable row level security;
alter table fin.asset_disposal enable row level security;
alter table fin.asset_dep      enable row level security;
alter table fin.budget         enable row level security;
alter table fin.budget_line    enable row level security;

do $$
declare t text;
begin
  foreach t in array array['asset_class', 'asset', 'asset_run', 'asset_disposal', 'asset_dep', 'budget', 'budget_line'] loop
    execute format('drop policy if exists %1$s_read on fin.%1$s', t);
    execute format('create policy %1$s_read on fin.%1$s for select to authenticated using (fin.role(org_id) is not null)', t);
  end loop;
  foreach t in array array['asset_class', 'asset', 'budget', 'budget_line'] loop
    execute format('drop policy if exists %1$s_write on fin.%1$s', t);
    execute format('create policy %1$s_write on fin.%1$s for all to authenticated using (fin.can_write(org_id)) with check (fin.can_write(org_id))', t);
  end loop;
  -- runs, depreciation lines and disposals are written only by the functions above
  foreach t in array array['asset_class', 'asset', 'asset_run', 'asset_disposal', 'asset_dep', 'budget', 'budget_line'] loop
    perform fin.audit_attach(('fin.' || t)::regclass);
    if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard(('fin.' || t)::regclass); end if;
  end loop;
end $$;

revoke all on fin.v_asset_dep from public, anon, authenticated;
grant select, insert, update, delete on fin.asset_class, fin.asset, fin.budget, fin.budget_line to authenticated, service_role;
grant select on fin.asset_run, fin.asset_disposal, fin.asset_dep to authenticated;
grant all on fin.asset_run, fin.asset_disposal, fin.asset_dep, fin.v_asset_dep to service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

revoke all on function fin._dim(date), fin._months_used(date, date), fin._dep_cum(text, numeric, numeric, numeric, numeric, date, date),
  fin._ensure_account(uuid, text, text, text, text, text), fin._asset_check(), fin._budget_line_frozen() from public, anon, authenticated;
revoke all on function fin.assets_setup(uuid), fin.asset_depreciation_run(uuid, date, text), fin.asset_run_cancel(bigint),
  fin.asset_dispose(bigint, date, numeric, bigint, text), fin.rpt_asset_register(uuid, date, date, bigint), fin.rpt_tax_block(uuid, text),
  fin.budget_set_annual(bigint, bigint, bigint, bigint, numeric, numeric[]), fin.budget_copy(bigint), fin.budget_approve(bigint),
  fin.rpt_budget_vs_actual(uuid, bigint, date, date, text), fin.budget_check(uuid, bigint, date, numeric, bigint, bigint) from public, anon;
grant execute on function fin.assets_setup(uuid), fin.asset_depreciation_run(uuid, date, text), fin.asset_run_cancel(bigint),
  fin.asset_dispose(bigint, date, numeric, bigint, text), fin.rpt_asset_register(uuid, date, date, bigint), fin.rpt_tax_block(uuid, text),
  fin.budget_set_annual(bigint, bigint, bigint, bigint, numeric, numeric[]), fin.budget_copy(bigint), fin.budget_approve(bigint),
  fin.rpt_budget_vs_actual(uuid, bigint, date, date, text), fin.budget_check(uuid, bigint, date, numeric, bigint, bigint) to authenticated, service_role;

-- Links into reference rows are checked when the change is saved (see 0055).
do $fix$
declare c record;
begin
  for c in select conrelid::regclass as t, conname from pg_constraint
           where connamespace = 'fin'::regnamespace and contype = 'f' and confdeltype = 'a' and not condeferrable
             and conrelid::regclass::text in ('fin.asset_class', 'fin.asset', 'fin.asset_run', 'fin.asset_disposal', 'fin.asset_dep', 'fin.budget', 'fin.budget_line') loop
    execute format('alter table %s alter constraint %I deferrable initially deferred', c.t, c.conname);
  end loop;
end $fix$;

notify pgrst, 'reload schema';
commit;
