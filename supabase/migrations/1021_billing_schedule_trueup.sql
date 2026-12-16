-- =============================================================================
-- 1021 Billing and renewals: the invoice schedule of each contract, renewal dates with reminders, and the student-growth true-up.
-- Owner, 16 Dec 2026. Spec: eternity-plans/pricing-calculator.md, "Student numbers grow during the contract".
--
-- Contract (on billing.customer): contract_start (default: go-live date, else the acceptance date), allowance_pct (free head-room
-- over the contracted count, e.g. 5), the count date (MM-DD) and whether it counts each year or each term (twice a year).
-- Schedule (worked out, not stored): years x periods (yearly 1, quarterly 4, monthly 12; per batch: one invoice). Year 1 period 1
-- is the invoice made at acceptance (1003). Each other period is issued by Billing when due (billing.period_invoice records it):
--   year 1: the quote's year-1 amount / periods;
--   year 2/3: billed students x the year's own per-student price / periods, where billed students = the contracted count for that
--   year (the quote's, the minimum) plus anyone counted above contracted + allowance, from the latest count. No refund below the
--   minimum. If the count reaches a better volume band of the quote's own rate card, that band's discount applies from the next
--   invoice on (price x (1 - new band) / (1 - old band)).
-- Count (billing.student_count): active students from CampusTwin itself (on roll: not left, not passed out), per campus, on the
-- count date (a daily job takes it; Billing can also count now). Billing and the customer see the same number.
-- True-up (billing.trueup): students above the year's billed count + allowance (less extra students already trued up that year)
-- x the year's own per-student price x months left in the contract year / 12. An extra invoice, never a re-price. The customer is
-- told first: Billing records the heads-up (there is no email sender yet: shown, never sent), and the invoice can be issued only
-- after trueup_notice_days (company setting, default 7). Billing may waive one, with a reason.
-- Renewals: renewal date = contract start + contract years; reminders due 90, 60 and 30 days before (shown; marked done by hand).
-- Who: money.view sees, money.manage acts (Owner, Admin, Billing), as in 1003. Every change is in the console activity log.
-- Self-test: scripts/test-1021.sql. Idempotent.
-- =============================================================================
begin;

alter table billing.customer add column if not exists contract_start date;
alter table billing.customer add column if not exists allowance_pct numeric(5, 2) not null default 0;
alter table billing.customer add column if not exists count_md text not null default '08-31';
alter table billing.customer add column if not exists count_every text not null default 'year';
alter table billing.customer drop constraint if exists customer_allowance_check;
alter table billing.customer add constraint customer_allowance_check check (allowance_pct between 0 and 50);
alter table billing.customer drop constraint if exists customer_count_md_check;
alter table billing.customer add constraint customer_count_md_check check (count_md ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$');
alter table billing.customer drop constraint if exists customer_count_every_check;
alter table billing.customer add constraint customer_count_every_check check (count_every in ('year', 'term'));

create table if not exists billing.period_invoice (
  customer_id bigint not null references billing.customer(id),
  year_no     integer not null check (year_no between 1 and 10),
  period_no   integer not null check (period_no between 1 and 12),
  invoice_id  bigint not null unique references billing.invoice(id),
  students    integer,
  pps         numeric(12, 2),
  amount      numeric(16, 2) not null,
  basis       jsonb,
  created_at  timestamptz not null default now(),
  primary key (customer_id, year_no, period_no)
);

create table if not exists billing.student_count (
  id            bigint generated always as identity primary key,
  customer_id   bigint not null references billing.customer(id),
  counted_on    date not null,
  contract_year integer not null,
  total         integer not null check (total >= 0),
  per_campus    jsonb not null,
  by_email      text not null,
  at            timestamptz not null default now(),
  unique (customer_id, counted_on)
);

create table if not exists billing.trueup (
  id            bigint generated always as identity primary key,
  customer_id   bigint not null references billing.customer(id),
  count_id      bigint not null unique references billing.student_count(id),
  contract_year integer not null,
  base          integer not null,         -- the year's billed count (contracted minimum or the count it was invoiced on)
  allowance     integer not null,         -- free head-room (students)
  earlier       integer not null,         -- extra students already trued up this contract year
  counted       integer not null,
  extra         integer not null check (extra > 0),
  pps           numeric(12, 2) not null,
  months_left   integer not null check (months_left between 0 and 12),
  amount        numeric(16, 2) not null,
  status        text not null default 'draft' check (status in ('draft', 'told', 'invoiced', 'waived')),
  told_at       timestamptz,
  told_by       text,
  told_note     text,
  invoice_id    bigint references billing.invoice(id),
  decided_by    text,
  decided_at    timestamptz,
  waive_reason  text,
  created_at    timestamptz not null default now()
);
create index if not exists trueup_customer on billing.trueup (customer_id, contract_year);

do $$ declare t text; begin
  foreach t in array array['period_invoice', 'student_count', 'trueup'] loop
    execute format('alter table billing.%I enable row level security', t);
    execute format('revoke all on billing.%I from public, anon, authenticated', t);
    execute format('grant all on billing.%I to service_role', t);
  end loop;
end $$;
grant usage, select on all sequences in schema billing to service_role;

update billing.setting set value = value || '{"trueup_notice_days": 7}'::jsonb where key = 'company' and not (value ? 'trueup_notice_days');

-- ------------------------------------------------------------ the contract
create or replace function billing._start(c billing.customer) returns date language sql stable set search_path = '' as $$
  select coalesce(c.contract_start, c.live_at::date, c.created_at::date)
$$;

create or replace function billing._periods(p_plan text) returns integer language sql immutable set search_path = '' as $$
  select case p_plan when 'quarterly' then 4 when 'monthly' then 12 else 1 end
$$;

-- which contract year a date falls in (1 = the first twelve months)
create or replace function billing._year_of(c billing.customer, d date) returns integer language sql stable set search_path = '' as $$
  select greatest(1, (extract(year from age(d, billing._start(c))) + 1)::int)
$$;

-- the date a period starts (and its invoice is due)
create or replace function billing._period_on(c billing.customer, y int, p int, n int) returns date language sql stable set search_path = '' as $$
  select (billing._start(c) + make_interval(months => (y - 1) * 12 + (p - 1) * (12 / n)))::date
$$;

-- one count date in a calendar year (a day past the month's end is the month's last day)
create or replace function billing._md(p_md text, p_year int) returns date language sql immutable set search_path = '' as $$
  select least(make_date(p_year, split_part(p_md, '-', 1)::int, 1) + (split_part(p_md, '-', 2)::int - 1),
               (make_date(p_year, split_part(p_md, '-', 1)::int, 1) + interval '1 month - 1 day')::date)
$$;
-- the latest count date on or before d (each year, or each term: the date and six months after it)
create or replace function billing._last_count_date(c billing.customer, d date) returns date language sql stable set search_path = '' as $$
  select max(x) from (
    select billing._md(c.count_md, y) x from generate_series(extract(year from d)::int - 1, extract(year from d)::int) y
    union all
    select (billing._md(c.count_md, y) + interval '6 months')::date from generate_series(extract(year from d)::int - 1, extract(year from d)::int) y where c.count_every = 'term'
  ) t where x <= d
$$;

-- the volume band discount (%) the quote's own rate card gives for n students
create or replace function billing._band(p_card bigint, n numeric) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select (e->>'pct')::numeric from sales.rate_card r, jsonb_array_elements(r.config->'volume_bands') e
                    where r.id = p_card and (e->>'from')::numeric <= n order by (e->>'from')::numeric desc limit 1), 0)
$$;

-- the contract, year by year: contracted students, the year's own price, its volume band, the year amount
create or replace function billing._contract(c billing.customer) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('years', coalesce((q.result->>'years')::int, 1), 'plan', coalesce(q.result->>'payment_plan', 'yearly'),
    'periods', case when q.result->>'payment_plan' = 'batch' then 1 else billing._periods(q.result->>'payment_plan') end,
    'card', q.rate_card_id, 'start', billing._start(c),
    'renewal_on', (billing._start(c) + make_interval(years => coalesce((q.result->>'years')::int, 1)))::date,
    'yearly', coalesce((select jsonb_agg(jsonb_build_object('year', (y->>'year')::int, 'students', round((y->>'students')::numeric)::int,
                 'pps', (y->>'price_per_student')::numeric, 'volume_pct', coalesce((y->>'volume_pct')::numeric, 0), 'amount', round((y->>'amount')::numeric)) order by (y->>'year')::int)
               from jsonb_array_elements(q.result->'yearly') y), '[]'::jsonb))
    from sales.quote q where q.id = c.quote_id
$$;

-- active students now, per campus, from CampusTwin itself (on roll: not left, not passed out)
create or replace function billing._active_students(c billing.customer) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('school_id', s.id, 'name', s.name,
           'students', (select count(*) from public.student st where st.school_id = s.id and app.student_on_roll(st.status))) order by s.name), '[]'::jsonb)
    from public.school s where s.id = c.school_id or (c.university_id is not null and s.university_id = c.university_id)
$$;

-- the year's billed count: what its first invoice was issued on, else the contracted minimum
create or replace function billing._base(c billing.customer, y int) returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select pi.students from billing.period_invoice pi where pi.customer_id = c.id and pi.year_no = y and pi.students is not null order by pi.period_no limit 1),
                  (select (e->>'students')::int from jsonb_array_elements(billing._contract(c)->'yearly') e where (e->>'year')::int = least(y, (billing._contract(c)->>'years')::int)))
$$;

-- what one period of year y would be invoiced at today (year 1: the quote's own amount; later years: on the latest count)
create or replace function billing._period_calc(c billing.customer, y int) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare k jsonb := billing._contract(c); n int := (k->>'periods')::int; yr jsonb; v_min int; v_counted int; v_allow int; v_billed int; v_band numeric; v_pps numeric;
begin
  select e into yr from jsonb_array_elements(k->'yearly') e where (e->>'year')::int = least(y, (k->>'years')::int);
  if y = 1 then
    return jsonb_build_object('students', (yr->>'students')::int, 'pps', (yr->>'pps')::numeric, 'amount', round((yr->>'amount')::numeric / n), 'how', 'the quote''s year-1 amount');
  end if;
  -- a year already invoiced keeps its basis for its other periods
  if exists (select 1 from billing.period_invoice where customer_id = c.id and year_no = y and students is not null) then
    select jsonb_build_object('students', pi.students, 'pps', pi.pps, 'amount', round(pi.students * pi.pps / n), 'how', 'as this year''s first invoice')
      into yr from billing.period_invoice pi where pi.customer_id = c.id and pi.year_no = y and pi.students is not null order by pi.period_no limit 1;
    return yr;
  end if;
  v_min := (yr->>'students')::int;
  select total into v_counted from billing.student_count where customer_id = c.id order by counted_on desc, id desc limit 1;
  v_allow := floor(v_min * c.allowance_pct / 100);
  v_billed := v_min + greatest(0, coalesce(v_counted, 0) - v_min - v_allow);
  v_pps := (yr->>'pps')::numeric;
  v_band := billing._band((k->>'card')::bigint, v_billed);
  if v_band > (yr->>'volume_pct')::numeric and (yr->>'volume_pct')::numeric < 100 then
    v_pps := round(v_pps * (1 - v_band / 100) / (1 - (yr->>'volume_pct')::numeric / 100));
  end if;
  return jsonb_build_object('students', v_billed, 'pps', v_pps, 'amount', round(v_billed * v_pps / n), 'contracted', v_min, 'counted', v_counted,
    'allowance', v_allow, 'band_pct', greatest(v_band, (yr->>'volume_pct')::numeric), 'quote_band_pct', (yr->>'volume_pct')::numeric,
    'how', case when coalesce(v_counted, 0) > v_min + v_allow then 'the latest count (above the contracted minimum)' else 'the contracted minimum' end);
end $$;

-- the schedule: every period with its date and state
create or replace function billing._schedule(c billing.customer) returns jsonb language sql stable security definer set search_path = '' as $$
  with k as (select billing._contract(c) k),
  p as (select y, pn, billing._period_on(c, y, pn, (k.k->>'periods')::int) on_date, (k.k->>'periods')::int n
          from k, generate_series(1, case when k.k->>'plan' = 'batch' then 1 else (k.k->>'years')::int end) y, generate_series(1, (k.k->>'periods')::int) pn)
  select coalesce(jsonb_agg(jsonb_build_object('year', p.y, 'period', p.pn, 'periods', p.n, 'on', p.on_date,
           'invoice', (select jsonb_build_object('id', i.id, 'number', i.number, 'status', i.status, 'total', i.total, 'kind', i.kind)
                         from billing.invoice i where i.id = coalesce(pi.invoice_id, case when p.y = 1 and p.pn = 1 then
                           (select min(x.id) from billing.invoice x where x.customer_id = c.id and not exists (select 1 from billing.trueup t where t.invoice_id = x.id)) end)),
           'students', pi.students, 'amount', pi.amount,
           'state', case when pi.invoice_id is not null or (p.y = 1 and p.pn = 1) then 'invoiced'
                         when p.on_date <= current_date + 30 then 'to issue' else 'later' end) order by p.y, p.pn), '[]'::jsonb)
    from p left join billing.period_invoice pi on pi.customer_id = c.id and pi.year_no = p.y and pi.period_no = p.pn
$$;

-- an invoice for the given lines (tax when our GSTIN and their state are known, else proforma), as 1003 / 1006 make them
create or replace function billing._invoice_for(c billing.customer, p_lines jsonb, p_by text, p_action text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_kind text; v_num text; v_id bigint; v_taxable numeric; q sales.quote;
begin
  select * into q from sales.quote where id = c.quote_id;
  select coalesce(sum(round((e->>'amount')::numeric)), 0) into v_taxable from jsonb_array_elements(p_lines) e;
  v_kind := case when billing._company_ready() and coalesce(c.state_code, left(c.gstin, 2)) is not null then 'tax' else 'proforma' end;
  v_num := billing._next(case when v_kind = 'tax' then 'CT' else 'PI' end, current_date);
  insert into billing.invoice (customer_id, quote_id, kind, number, proforma_number, issue_date, due_date, lines, taxable, gst_pct, gst, total, company, buyer, created_by,
                               finalised_at, finalised_by)
  values (c.id, q.id, v_kind, v_num, case when v_kind = 'proforma' then v_num end, current_date, current_date + coalesce((billing._company()->>'payment_days')::int, 15),
          p_lines, v_taxable, coalesce((q.result->>'gst_pct')::numeric, 18), 0, v_taxable, billing._company() || jsonb_build_object('sac', coalesce(billing._company()->>'sac', '998315')),
          billing._buyer(c), lower(p_by), case when v_kind = 'tax' then now() end, case when v_kind = 'tax' then lower(p_by) end)
  returning id into v_id;
  perform billing._split(v_id);
  perform billing._log(p_by, p_action, v_num, jsonb_build_object('customer', c.name));
  return v_id;
end $$;

-- take the count now (Billing's button, or the daily job on the count date); a true-up is drafted when students are above
create or replace function billing._count(p_customer bigint, p_by text, p_on date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c billing.customer; v_campus jsonb; v_total int; v_y int; v_cid bigint; v_base int; v_allow int; v_earlier int; v_extra int; v_pps numeric;
        v_end date; v_ml int; k jsonb; v_t bigint;
begin
  select * into c from billing.customer where id = p_customer;
  if c.school_id is null and c.university_id is null then return jsonb_build_object('error', 'The account is not live, so there is nothing to count.'); end if;
  v_campus := billing._active_students(c);
  select coalesce(sum((e->>'students')::int), 0) into v_total from jsonb_array_elements(v_campus) e;
  v_y := billing._year_of(c, p_on);
  insert into billing.student_count (customer_id, counted_on, contract_year, total, per_campus, by_email)
  values (c.id, p_on, v_y, v_total, v_campus, lower(p_by))
  on conflict (customer_id, counted_on) do update set total = excluded.total, per_campus = excluded.per_campus, by_email = excluded.by_email, at = now(), contract_year = excluded.contract_year
  returning id into v_cid;
  k := billing._contract(c);
  -- a count after the contract ended: no true-up (the renewal quotes afresh)
  if v_y > (k->>'years')::int then return jsonb_build_object('ok', true, 'count_id', v_cid, 'total', v_total, 'trueup', null); end if;
  -- in year 2 or 3 before that year's first invoice: the invoice itself bills the count (no true-up)
  if v_y >= 2 and not exists (select 1 from billing.period_invoice where customer_id = c.id and year_no = v_y) then
    delete from billing.trueup where count_id = v_cid and status = 'draft';
    return jsonb_build_object('ok', true, 'count_id', v_cid, 'total', v_total, 'trueup', null, 'note', 'Billed on this contract year''s first invoice.');
  end if;
  v_base := billing._base(c, v_y);
  v_allow := floor(v_base * c.allowance_pct / 100);
  select coalesce(sum(t.extra), 0) into v_earlier from billing.trueup t where t.customer_id = c.id and t.contract_year = v_y and t.status in ('draft', 'told', 'invoiced') and t.count_id <> v_cid;
  v_extra := v_total - v_base - v_allow - v_earlier;
  delete from billing.trueup where count_id = v_cid and status = 'draft';
  if v_extra <= 0 or exists (select 1 from billing.trueup where count_id = v_cid) then
    return jsonb_build_object('ok', true, 'count_id', v_cid, 'total', v_total, 'trueup', null);
  end if;
  select (e->>'pps')::numeric into v_pps from jsonb_array_elements(k->'yearly') e where (e->>'year')::int = v_y;
  v_pps := coalesce((select pi.pps from billing.period_invoice pi where pi.customer_id = c.id and pi.year_no = v_y and pi.pps is not null order by pi.period_no limit 1), v_pps);
  v_end := (billing._start(c) + make_interval(years => v_y))::date;
  v_ml := least(12, greatest(0, (extract(year from age(v_end, p_on)) * 12 + extract(month from age(v_end, p_on)) + case when extract(day from age(v_end, p_on)) > 0 then 1 else 0 end)::int));
  insert into billing.trueup (customer_id, count_id, contract_year, base, allowance, earlier, counted, extra, pps, months_left, amount)
  values (c.id, v_cid, v_y, v_base, v_allow, v_earlier, v_total, v_extra, v_pps, v_ml, round(v_extra * v_pps * v_ml / 12))
  returning id into v_t;
  perform billing._log(p_by, 'drafted true-up', c.name, jsonb_build_object('year', v_y, 'counted', v_total, 'extra', v_extra, 'months_left', v_ml));
  return jsonb_build_object('ok', true, 'count_id', v_cid, 'total', v_total, 'trueup', v_t);
end $$;

-- the daily job: every live contract whose count date has come without a count since
create or replace function billing.count_due() returns integer
language plpgsql security definer set search_path = '' as $$
declare c billing.customer; d date; n int := 0;
begin
  for c in select * from billing.customer where live_at is not null and (school_id is not null or university_id is not null) loop
    d := billing._last_count_date(c, current_date);
    if d is null or d < billing._start(c) then continue; end if;
    if exists (select 1 from billing.student_count s where s.customer_id = c.id and s.counted_on >= d) then continue; end if;
    perform billing._count(c.id, 'system (count date)', current_date);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------ the console's calls
create or replace function core.billing_schedule(p_email text, p_customer bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c billing.customer; k jsonb; v_y int;
begin
  if not console._has(p_email, 'money.view') then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into c from billing.customer where id = p_customer;
  if c.id is null then return jsonb_build_object('error', 'Not found.'); end if;
  k := billing._contract(c);
  v_y := billing._year_of(c, current_date);
  return jsonb_build_object('ok', true, 'can_manage', console._has(p_email, 'money.manage'),
    'contract', k || jsonb_build_object('allowance_pct', c.allowance_pct, 'count_md', c.count_md, 'count_every', c.count_every, 'start_set', c.contract_start,
        'year_now', v_y, 'next_count', (select min(x) from (select billing._md(c.count_md, y) x from generate_series(extract(year from current_date)::int, extract(year from current_date)::int + 1) y
                                       union all select (billing._md(c.count_md, y) + interval '6 months')::date from generate_series(extract(year from current_date)::int - 1, extract(year from current_date)::int + 1) y where c.count_every = 'term') t where x > current_date),
        'next_year_calc', case when v_y < (k->>'years')::int then billing._period_calc(c, v_y + 1) end),
    'schedule', billing._schedule(c),
    'counts', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'on', s.counted_on, 'year', s.contract_year, 'total', s.total, 'per_campus', s.per_campus, 'by', s.by_email) order by s.counted_on desc)
                          from (select * from billing.student_count where customer_id = c.id order by counted_on desc limit 12) s), '[]'::jsonb),
    'active_now', case when c.school_id is not null or c.university_id is not null then billing._active_students(c) end,
    'trueups', coalesce((select jsonb_agg(to_jsonb(t) - 'decided_by' || jsonb_build_object('invoice', (select i.number from billing.invoice i where i.id = t.invoice_id),
                   'can_issue_on', (t.told_at::date + coalesce((billing._company()->>'trueup_notice_days')::int, 7))) order by t.id desc)
                          from billing.trueup t where t.customer_id = c.id), '[]'::jsonb));
end $$;

create or replace function core.billing_contract_set(p_email text, p_customer bigint, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c billing.customer; v_start date; v_allow numeric; v_md text := btrim(coalesce(p_in->>'count_md', '')); v_every text := coalesce(nullif(p_in->>'count_every', ''), 'year');
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Only Billing, an Owner or an Admin changes the contract.'); end if;
  select * into c from billing.customer where id = p_customer for update;
  if c.id is null then return jsonb_build_object('error', 'Not found.'); end if;
  begin
    v_start := nullif(p_in->>'contract_start', '')::date;
    v_allow := coalesce(nullif(p_in->>'allowance_pct', '')::numeric, 0);
  exception when others then return jsonb_build_object('error', 'Check the date and the allowance.');
  end;
  if v_allow < 0 or v_allow > 50 then return jsonb_build_object('error', 'The allowance is 0 to 50%.'); end if;
  if v_md !~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' then return jsonb_build_object('error', 'The count date is month-day, e.g. 08-31.'); end if;
  if v_every not in ('year', 'term') then return jsonb_build_object('error', 'Count each year or each term.'); end if;
  if v_start is not null and exists (select 1 from billing.period_invoice where customer_id = c.id) and v_start is distinct from billing._start(c) then
    return jsonb_build_object('error', 'Later invoices are already issued on the current start date; it cannot move now.'); end if;
  update billing.customer set contract_start = v_start, allowance_pct = v_allow, count_md = v_md, count_every = v_every where id = c.id;
  perform billing._log(p_email, 'changed contract terms', c.name, p_in);
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.billing_count_now(p_email text, p_customer bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Not allowed.'); end if;
  if not exists (select 1 from billing.customer where id = p_customer) then return jsonb_build_object('error', 'Not found.'); end if;
  return billing._count(p_customer, p_email, current_date);
end $$;

-- issue one scheduled period's invoice (up to 30 days before its date)
create or replace function core.billing_period_issue(p_email text, p_customer bigint, p_year int, p_period int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c billing.customer; k jsonb; v_on date; r jsonb; v_inv bigint; v_label text; n int;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Only Billing, an Owner or an Admin issues invoices.'); end if;
  select * into c from billing.customer where id = p_customer for update;
  if c.id is null then return jsonb_build_object('error', 'Not found.'); end if;
  k := billing._contract(c); n := (k->>'periods')::int;
  if p_year < 1 or p_period < 1 or p_period > n or p_year > (case when k->>'plan' = 'batch' then 1 else (k->>'years')::int end) then return jsonb_build_object('error', 'No such period in the contract.'); end if;
  if p_year = 1 and p_period = 1 then return jsonb_build_object('error', 'The first invoice was made when the quote was accepted.'); end if;
  if exists (select 1 from billing.period_invoice where customer_id = c.id and year_no = p_year and period_no = p_period) then return jsonb_build_object('error', 'Already issued.'); end if;
  v_on := billing._period_on(c, p_year, p_period, n);
  if v_on > current_date + 30 then return jsonb_build_object('error', 'Too early: this period starts on ' || to_char(v_on, 'DD Mon YYYY') || ' (issue up to 30 days before).'); end if;
  r := billing._period_calc(c, p_year);
  v_label := 'CampusTwin subscription, year ' || p_year || case k->>'plan' when 'quarterly' then ', quarter ' || p_period when 'monthly' then ', month ' || p_period else '' end;
  v_inv := billing._invoice_for(c, jsonb_build_array(jsonb_build_object('description', v_label,
             'detail', (r->>'students') || ' students at ' || (r->>'pps') || ' per student per year' || case when n > 1 then ', 1/' || n || ' of the year' else '' end
                       || case when p_year > 1 then ' (' || (r->>'how') || ')' else '' end, 'amount', (r->>'amount')::numeric)), p_email, 'issued scheduled invoice');
  insert into billing.period_invoice (customer_id, year_no, period_no, invoice_id, students, pps, amount, basis)
  values (c.id, p_year, p_period, v_inv, (r->>'students')::int, (r->>'pps')::numeric, (r->>'amount')::numeric, r);
  return jsonb_build_object('ok', true, 'invoice_id', v_inv, 'number', (select number from billing.invoice where id = v_inv));
end $$;

-- the customer was told about a true-up (by email or phone, by hand: there is no sender yet)
create or replace function core.billing_trueup_told(p_email text, p_id bigint, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t billing.trueup;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into t from billing.trueup where id = p_id for update;
  if t.id is null or t.status <> 'draft' then return jsonb_build_object('error', 'Only a drafted true-up is told to the customer.'); end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then return jsonb_build_object('error', 'Say how and to whom (e.g. emailed the principal).'); end if;
  update billing.trueup set status = 'told', told_at = now(), told_by = lower(p_email), told_note = left(btrim(p_note), 500) where id = t.id;
  perform billing._log(p_email, 'told customer of true-up', (select name from billing.customer where id = t.customer_id), jsonb_build_object('trueup', t.id, 'note', p_note));
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.billing_trueup_issue(p_email text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t billing.trueup; c billing.customer; v_inv bigint; v_days int := coalesce((billing._company()->>'trueup_notice_days')::int, 7);
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into t from billing.trueup where id = p_id for update;
  if t.id is null or t.status <> 'told' then return jsonb_build_object('error', 'Tell the customer first; the invoice follows the heads-up.'); end if;
  if t.told_at::date + v_days > current_date then
    return jsonb_build_object('error', 'The customer was told on ' || to_char(t.told_at, 'DD Mon') || '; the invoice can be issued from ' || to_char(t.told_at::date + v_days, 'DD Mon YYYY') || '.'); end if;
  if t.amount <= 0 then return jsonb_build_object('error', 'Nothing to invoice (no months left in the contract year). Waive it.'); end if;
  select * into c from billing.customer where id = t.customer_id;
  v_inv := billing._invoice_for(c, jsonb_build_array(jsonb_build_object('description', 'CampusTwin: extra students, contract year ' || t.contract_year,
             'detail', t.extra || ' students above ' || (t.base + t.allowance + t.earlier) || ' (count of ' || t.counted || ') at ' || t.pps || ' per student per year, '
                       || t.months_left || ' of 12 months', 'amount', t.amount)), p_email, 'issued true-up invoice');
  update billing.trueup set status = 'invoiced', invoice_id = v_inv, decided_by = lower(p_email), decided_at = now() where id = t.id;
  return jsonb_build_object('ok', true, 'invoice_id', v_inv, 'number', (select number from billing.invoice where id = v_inv));
end $$;

create or replace function core.billing_trueup_waive(p_email text, p_id bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t billing.trueup;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into t from billing.trueup where id = p_id for update;
  if t.id is null or t.status not in ('draft', 'told') then return jsonb_build_object('error', 'Only an open true-up can be waived.'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then return jsonb_build_object('error', 'Give the reason.'); end if;
  update billing.trueup set status = 'waived', waive_reason = left(btrim(p_reason), 500), decided_by = lower(p_email), decided_at = now() where id = t.id;
  perform billing._log(p_email, 'waived true-up', (select name from billing.customer where id = t.customer_id), jsonb_build_object('trueup', t.id, 'reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

-- across customers: renewals coming, invoices to issue, students over contract (and true-ups waiting)
create or replace function core.billing_renewals(p_email text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not console._has(p_email, 'money.view') then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object('ok', true, 'can_manage', console._has(p_email, 'money.manage'),
    'renewals', coalesce((select jsonb_agg(x order by x->>'renewal_on') from (
        select jsonb_build_object('customer_id', c.id, 'customer', c.name, 'live', c.live_at is not null, 'restricted', c.restricted,
                 'renewal_on', (k->>'renewal_on')::date, 'days', (k->>'renewal_on')::date - current_date, 'years', (k->>'years')::int,
                 'due', case when (k->>'renewal_on')::date - current_date <= 30 then 30 when (k->>'renewal_on')::date - current_date <= 60 then 60
                             when (k->>'renewal_on')::date - current_date <= 90 then 90 end,
                 'reminded', (select jsonb_object_agg(split_part(r.ref, ':', 3), r.at) from billing.reminder r where r.customer_id = c.id and r.ref like 'ren:' || c.id || ':%')) x
          from billing.customer c, lateral (select billing._contract(c) k) kk
         where (k->>'renewal_on')::date >= current_date - 60 and (k->>'renewal_on')::date <= current_date + 120) t), '[]'::jsonb),
    'to_issue', coalesce((select jsonb_agg(jsonb_build_object('customer_id', c.id, 'customer', c.name) || p order by p->>'on')
        from billing.customer c, lateral jsonb_array_elements(billing._schedule(c)) p where p->>'state' = 'to issue'), '[]'::jsonb),
    'over', coalesce((select jsonb_agg(x order by (x->>'over')::int desc) from (
        select jsonb_build_object('customer_id', c.id, 'customer', c.name, 'counted_on', s.counted_on, 'counted', s.total, 'year', s.contract_year,
                 'base', billing._base(c, s.contract_year), 'allowance', floor(billing._base(c, s.contract_year) * c.allowance_pct / 100),
                 'over', s.total - billing._base(c, s.contract_year),
                 'trueup', (select jsonb_build_object('id', t.id, 'status', t.status, 'amount', t.amount, 'told_at', t.told_at) from billing.trueup t where t.count_id = s.id)) x
          from billing.customer c
          join lateral (select * from billing.student_count s2 where s2.customer_id = c.id order by s2.counted_on desc, s2.id desc limit 1) s on true
         where s.total > billing._base(c, s.contract_year)) t), '[]'::jsonb),
    'trueups_open', (select count(*) from billing.trueup where status in ('draft', 'told')));
end $$;

-- reminders: invoices / payments / POs (1003), and now renewals (ren:<customer>:<90|60|30>) and true-ups (tu:<id>)
create or replace function core.billing_reminder_done(p_email text, p_customer bigint, p_ref text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not (console._has(p_email, 'money.manage') or console._has(p_email, 'golive')) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if not exists (select 1 from billing.customer where id = p_customer) then return jsonb_build_object('error', 'Not found.'); end if;
  if coalesce(p_ref, '') !~ '^((inv|pay|po|tu):[0-9]{1,12}|ren:[0-9]{1,12}:(90|60|30))$' then return jsonb_build_object('error', 'Unknown reminder.'); end if;
  if p_ref like 'ren:%' and split_part(p_ref, ':', 2)::bigint <> p_customer then return jsonb_build_object('error', 'Unknown reminder.'); end if;
  insert into billing.reminder (customer_id, ref, note, by_email) values (p_customer, p_ref, left(nullif(btrim(p_note), ''), 500), lower(p_email));
  perform billing._log(p_email, 'reminded customer', (select name from billing.customer where id = p_customer), jsonb_build_object('ref', p_ref, 'note', p_note));
  return jsonb_build_object('ok', true);
end $$;

-- the daily count (06:30 IST), on live only: migrate.sh switches jobs off on the sandbox
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'billing-count-due';
    perform cron.schedule('billing-count-due', '0 1 * * *', 'select billing.count_due();');
  end if;
end $$;

-- ------------------------------------------------------------ grants: the console server only
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'billing' or (n.nspname = 'core' and p.proname like 'billing\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
