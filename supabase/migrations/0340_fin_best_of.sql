-- Eternity Finance 0340 (best-of round): ageing, party statements, cash flow, ratios, GSTR-2B reconciliation, recurring invoices and bills,
-- cheque register. New tables only; no existing function is replaced. Roles: viewers read, writers (owner, finance head, accountant) change.
begin;

-- ------------------------------------------------------------ reports
create or replace function fin.rpt_ageing(p_org uuid, p_kind text, p_as_on date)
returns table(party_id bigint, party text, voucher_id bigint, number text, date date, due_date date, total numeric, paid numeric, balance numeric, days_over int)
language sql stable security definer set search_path = '' as $$
  select v.party_id, coalesce(p.name, 'No party'), v.id, v.number, v.date, coalesce(v.due_date, v.date), v.total, coalesce(a.s, 0), v.total - coalesce(a.s, 0),
         greatest(p_as_on - coalesce(v.due_date, v.date), 0)
  from fin.voucher v
  left join fin.party p on p.id = v.party_id and p.org_id = v.org_id
  left join lateral (select sum(al.amount) s from fin.allocation al join fin.voucher r on r.id = al.voucher_id
                     where al.against_id = v.id and r.status = 'posted' and r.date <= p_as_on) a on true
  where v.org_id = p_org and fin.has_role(p_org, 'viewer') and v.status = 'posted' and v.date <= p_as_on
    and v.kind = case p_kind when 'receivable' then 'sales_invoice' when 'payable' then 'purchase_bill' else null end
    and v.total - coalesce(a.s, 0) > 0.004
  order by 2, v.date, v.id
  limit 5000
$$;

create or replace function fin.party_statement(p_org uuid, p_party bigint, p_from date, p_to date)
returns table(row_type text, date date, voucher_id bigint, kind text, number text, narration text, debit numeric, credit numeric, balance numeric)
language sql stable security definer set search_path = '' as $$
  with g as (
    select e.id, e.date, e.voucher_id, e.debit, e.credit, e.narration from fin.gl_entry e join fin.account a on a.id = e.account_id
    where e.org_id = p_org and e.party_id = p_party and a.account_type in ('receivable', 'payable') and e.date <= p_to and fin.has_role(p_org, 'viewer')),
  op as (select coalesce(sum(debit - credit), 0) b from g where date < p_from)
  select * from (
    select 'opening'::text row_type, p_from date, null::bigint voucher_id, null::text kind, null::text number, 'Opening balance'::text narration, null::numeric debit, null::numeric credit, op.b balance from op
    union all
    select 'line', x.date, x.voucher_id, v.kind, v.number, coalesce(x.narration, v.narration), x.debit, x.credit, op.b + sum(x.debit - x.credit) over (order by x.date, x.id)
    from (select * from g where date >= p_from) x join fin.voucher v on v.id = x.voucher_id cross join op) q
  order by (q.row_type <> 'opening'), q.date, q.voucher_id
$$;

create or replace function fin.rpt_cash_flow(p_org uuid, p_from date, p_to date)
returns table(section text, label text, amount numeric, sort int)
language plpgsql stable security definer set search_path = '' as $$
declare s numeric[]; k text; cats text[] := array['surplus','accum','recv','oasset','pay','oliab','fa','loan','equity','cash']; i int;
        v_open numeric; v_chg numeric; v_net numeric; v_sum numeric;
begin
  if not fin.has_role(p_org, 'viewer') then return; end if;
  s := array_fill(0::numeric, array[10]);
  for k, v_sum in
    select c.cat, sum(c.dc) from (
      select case
        when a.root_type in ('income', 'expense') then 'surplus'
        when a.account_type in ('bank', 'cash') then 'cash'
        when a.id in (select ac.accum_account_id from fin.asset_class ac where ac.org_id = p_org and ac.accum_account_id is not null) then 'accum'
        when a.account_type = 'fixed_asset' then 'fa'
        when a.root_type = 'asset' and a.account_type = 'receivable' then 'recv'
        when a.root_type = 'asset' then 'oasset'
        when a.root_type = 'liability' and a.account_type = 'payable' then 'pay'
        when a.root_type = 'liability' and a.name ilike '%loan%' then 'loan'
        when a.root_type = 'liability' then 'oliab'
        else 'equity' end cat, e.debit - e.credit dc
      from fin.gl_entry e join fin.account a on a.id = e.account_id
      where e.org_id = p_org and e.date between p_from and p_to and not e.is_closing) c group by c.cat
  loop
    i := array_position(cats, k); s[i] := v_sum;
  end loop;
  select coalesce(sum(e.debit - e.credit), 0) into v_open from fin.gl_entry e join fin.account a on a.id = e.account_id
   where e.org_id = p_org and e.date < p_from and a.account_type in ('bank', 'cash');
  v_chg := s[10];
  v_net := -(s[1] + s[2] + s[3] + s[4] + s[5] + s[6] + s[7] + s[8] + s[9]);
  return query select t.a, t.b, t.c, t.d from (values
    ('Operating'::text, 'Surplus or deficit for the period'::text, -s[1], 10),
    ('Operating', 'Add back: depreciation (accumulated depreciation built up)', -s[2], 11),
    ('Operating', '(Increase) or decrease in receivables', -s[3], 12),
    ('Operating', '(Increase) or decrease in other current assets and advances', -s[4], 13),
    ('Operating', 'Increase or (decrease) in payables', -s[5], 14),
    ('Operating', 'Increase or (decrease) in other liabilities and taxes payable', -s[6], 15),
    ('Investing', '(Purchase) or sale of fixed assets at cost', -s[7], 30),
    ('Financing', 'Funds, corpus and capital received or (returned)', -s[9], 40),
    ('Financing', 'Loans taken or (repaid)', -s[8], 41),
    ('Summary', 'Net change in cash and bank (from the statement)', v_net, 50),
    ('Summary', 'Cash and bank at the start', v_open, 51),
    ('Summary', 'Cash and bank at the end', v_open + v_chg, 52),
    ('Summary', 'Difference between the statement and the books (should be nil)', round(v_net - v_chg, 2), 53)) t(a, b, c, d)
   where t.d >= 50 or t.c <> 0 or t.d = 10
   order by t.d;
end $$;

create or replace function fin.rpt_ratios(p_org uuid, p_from date, p_to date)
returns table(label text, value numeric, unit text, note text, sort int)
language plpgsql stable security definer set search_path = '' as $$
declare cash numeric; recv numeric; oas numeric; pay numeric; oliab numeric; loans numeric; eq numeric; inc numeric; exp numeric; sal numeric; days int := greatest(p_to - p_from + 1, 1);
        ca numeric; cl numeric; nw numeric; fa numeric;
begin
  if not fin.has_role(p_org, 'viewer') then return; end if;
  select coalesce(sum(e.debit - e.credit) filter (where a.account_type in ('bank', 'cash')), 0),
         coalesce(sum(e.debit - e.credit) filter (where a.root_type = 'asset' and a.account_type = 'receivable'), 0),
         coalesce(sum(e.debit - e.credit) filter (where a.root_type = 'asset' and coalesce(a.account_type, '') not in ('receivable', 'bank', 'cash', 'fixed_asset')), 0),
         coalesce(sum(e.credit - e.debit) filter (where a.root_type = 'liability' and a.account_type = 'payable'), 0),
         coalesce(sum(e.credit - e.debit) filter (where a.root_type = 'liability' and coalesce(a.account_type, '') <> 'payable' and a.name not ilike '%loan%'), 0),
         coalesce(sum(e.credit - e.debit) filter (where a.root_type = 'liability' and a.name ilike '%loan%'), 0),
         coalesce(sum(e.credit - e.debit) filter (where a.root_type in ('equity', 'income', 'expense')), 0),
         coalesce(sum(e.debit - e.credit) filter (where a.account_type = 'fixed_asset'), 0)
    into cash, recv, oas, pay, oliab, loans, eq, fa
    from fin.gl_entry e join fin.account a on a.id = e.account_id where e.org_id = p_org and e.date <= p_to;
  select coalesce(sum(e.credit - e.debit) filter (where a.root_type = 'income'), 0), coalesce(sum(e.debit - e.credit) filter (where a.root_type = 'expense'), 0),
         coalesce(sum(e.debit - e.credit) filter (where a.root_type = 'expense' and a.name ~* 'salar|wage|staff|stipend'), 0)
    into inc, exp, sal
    from fin.gl_entry e join fin.account a on a.id = e.account_id where e.org_id = p_org and e.date between p_from and p_to and not e.is_closing;
  ca := cash + recv + oas; cl := pay + oliab; nw := eq;
  return query select t.a, t.b, t.c, t.d, t.e from (values
    ('Current ratio'::text, round(ca / nullif(cl, 0), 2), 'times'::text, 'Cash, bank, receivables and advances against payables and other current liabilities. Above 1 is comfortable.'::text, 10),
    ('Quick ratio', round((cash + recv) / nullif(cl, 0), 2), 'times', 'The same without advances and prepaid items.', 20),
    ('Cash and bank balance', round(cash, 2), 'rupees', 'At the end of the period.', 30),
    ('Income for the period', round(inc, 2), 'rupees', null, 40),
    ('Expenditure for the period', round(exp, 2), 'rupees', null, 50),
    ('Surplus margin', round(100 * (inc - exp) / nullif(inc, 0), 1), 'percent', 'Surplus or deficit as a share of income.', 60),
    ('Staff cost share of income', round(100 * sal / nullif(inc, 0), 1), 'percent', 'Salary, wage and staff expense accounts as a share of income.', 70),
    ('Receivable days', round(recv / nullif(inc, 0) * days, 0), 'days', 'Receivables as days of income (an estimate; fee income is mostly collected at once).', 80),
    ('Payable days', round(pay / nullif(exp, 0) * days, 0), 'days', 'Payables as days of expenditure.', 90),
    ('Months of expenditure in cash', round(cash / nullif(exp / (days / 30.0), 0), 1), 'months', 'How long cash and bank would meet the period''s average spending.', 100),
    ('Net worth (funds and surplus)', round(nw, 2), 'rupees', 'Corpus, funds and reserves plus accumulated surplus.', 110),
    ('Loans against net worth', round(loans / nullif(nw, 0), 2), 'times', null, 120),
    ('Fixed assets at cost against net worth', round(fa / nullif(nw, 0), 2), 'times', null, 130)) t(a, b, c, d, e)
    where t.b is not null
    order by t.e;
end $$;

-- ------------------------------------------------------------ GSTR-2B reconciliation
create table if not exists fin.gstr2b_import (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  period text not null check (period ~ '^[0-9]{6}$'),
  file_name text,
  rows int not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (org_id, period)
);
create table if not exists fin.gstr2b_row (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  import_id bigint not null references fin.gstr2b_import(id) on delete cascade,
  ctin text not null, supplier text, inum text not null, inum_norm text not null, idt date, doc_type text,
  val numeric not null default 0, txval numeric not null default 0, igst numeric not null default 0, cgst numeric not null default 0, sgst numeric not null default 0, cess numeric not null default 0,
  itc_avail text, rev boolean not null default false,
  status text not null default 'missing_in_books' check (status in ('matched', 'mismatch', 'missing_in_books')),
  voucher_id bigint references fin.voucher(id) on delete set null, diff jsonb
);
create index if not exists gstr2b_row_import on fin.gstr2b_row (import_id);
create index if not exists gstr2b_row_org on fin.gstr2b_row (org_id);

create or replace function fin._norm_inv(t text) returns text language sql immutable set search_path = '' as
$$ select ltrim(upper(regexp_replace(coalesce(t, ''), '[^A-Za-z0-9]', '', 'g')), '0') $$;

create or replace function fin.gstr2b_match(p_import bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; n int := 0; r record; b record; v_b2b numeric;
begin
  select org_id into v_org from fin.gstr2b_import where id = p_import;
  if v_org is null or not fin.can_write(v_org) then raise exception 'You cannot change these books'; end if;
  for r in select * from fin.gstr2b_row where import_id = p_import loop
    select v.id, v.subtotal, v.tax_total into b from fin.voucher v join fin.party p on p.id = v.party_id and p.org_id = v.org_id
      where v.org_id = v_org and v.kind = 'purchase_bill' and v.status = 'posted' and upper(replace(coalesce(p.gstin, ''), ' ', '')) = r.ctin
        and fin._norm_inv(v.reference) = r.inum_norm order by v.id limit 1;
    v_b2b := r.igst + r.cgst + r.sgst + r.cess;
    if not found then
      update fin.gstr2b_row set status = 'missing_in_books', voucher_id = null, diff = null where id = r.id;
    elsif abs(coalesce(b.subtotal, 0) - r.txval) <= 1 and abs(coalesce(b.tax_total, 0) - v_b2b) <= 1 then
      update fin.gstr2b_row set status = 'matched', voucher_id = b.id, diff = null where id = r.id; n := n + 1;
    else
      update fin.gstr2b_row set status = 'mismatch', voucher_id = b.id,
        diff = jsonb_build_object('books_taxable', b.subtotal, 'portal_taxable', r.txval, 'books_tax', b.tax_total, 'portal_tax', v_b2b) where id = r.id;
    end if;
  end loop;
  return n;
end $$;

create or replace function fin.gstr2b_import(p_org uuid, p_file text, p_doc jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_b2b jsonb; v_period text; v_id bigint; s jsonb; i jsonb; n int := 0; v_dt date; v_items jsonb;
        t numeric; ig numeric; cg numeric; sg numeric; ce numeric;
begin
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  v_b2b := coalesce(p_doc #> '{data,docdata,b2b}', p_doc #> '{docdata,b2b}', p_doc -> 'b2b');
  v_period := coalesce(p_doc #>> '{data,rtnprd}', p_doc ->> 'rtnprd');
  if v_b2b is null or jsonb_typeof(v_b2b) <> 'array' then raise exception 'This is not a GSTR-2B file: the supplier invoices (b2b) were not found'; end if;
  if v_period is null or v_period !~ '^[0-9]{6}$' then raise exception 'The return period (rtnprd) is missing from the file'; end if;
  delete from fin.gstr2b_import where org_id = p_org and period = v_period;
  insert into fin.gstr2b_import (org_id, period, file_name) values (p_org, v_period, left(p_file, 200)) returning id into v_id;
  for s in select * from jsonb_array_elements(v_b2b) loop
    for i in select * from jsonb_array_elements(coalesce(s -> 'inv', '[]'::jsonb)) loop
      n := n + 1;
      if n > 20000 then raise exception 'At most 20,000 invoices in one file'; end if;
      v_dt := null;
      begin v_dt := to_date(i ->> 'dt', 'DD-MM-YYYY'); exception when others then v_dt := null; end;
      v_items := i -> 'items';
      if v_items is not null and jsonb_typeof(v_items) = 'array' and jsonb_array_length(v_items) > 0 then
        select coalesce(sum((x ->> 'txval')::numeric), 0), coalesce(sum((x ->> 'igst')::numeric), 0), coalesce(sum((x ->> 'cgst')::numeric), 0),
               coalesce(sum((x ->> 'sgst')::numeric), 0), coalesce(sum((x ->> 'cess')::numeric), 0) into t, ig, cg, sg, ce from jsonb_array_elements(v_items) x;
      else
        t := coalesce((i ->> 'txval')::numeric, 0); ig := coalesce((i ->> 'igst')::numeric, 0); cg := coalesce((i ->> 'cgst')::numeric, 0);
        sg := coalesce((i ->> 'sgst')::numeric, 0); ce := coalesce((i ->> 'cess')::numeric, 0);
      end if;
      insert into fin.gstr2b_row (org_id, import_id, ctin, supplier, inum, inum_norm, idt, doc_type, val, txval, igst, cgst, sgst, cess, itc_avail, rev)
      values (p_org, v_id, upper(replace(coalesce(s ->> 'ctin', ''), ' ', '')), left(s ->> 'trdnm', 200), left(coalesce(i ->> 'inum', ''), 60), fin._norm_inv(i ->> 'inum'), v_dt,
              left(i ->> 'typ', 20), coalesce((i ->> 'val')::numeric, t + ig + cg + sg + ce), t, ig, cg, sg, ce, left(i ->> 'itcavl', 1), coalesce(upper(i ->> 'rev') = 'Y', false));
    end loop;
  end loop;
  update fin.gstr2b_import set rows = n where id = v_id;
  perform fin.gstr2b_match(v_id);
  return v_id;
end $$;

-- bills in the books for that month that the portal does not show (the supplier has not filed, or the bill number differs)
create or replace function fin.gstr2b_books_only(p_import bigint)
returns table(voucher_id bigint, number text, date date, reference text, party text, gstin text, subtotal numeric, tax_total numeric, itc text)
language sql stable security definer set search_path = '' as $$
  select v.id, v.number, v.date, v.reference, p.name, p.gstin, v.subtotal, v.tax_total, t.itc
  from fin.gstr2b_import i
  join fin.voucher v on v.org_id = i.org_id and v.kind = 'purchase_bill' and v.status = 'posted' and coalesce(v.tax_total, 0) > 0
       and to_char(v.date, 'MMYYYY') = i.period
  left join fin.party p on p.id = v.party_id and p.org_id = v.org_id
  left join fin.voucher_tax t on t.voucher_id = v.id
  where i.id = p_import and fin.has_role(i.org_id, 'viewer') and coalesce(t.itc, '') <> 'ineligible'
    and not exists (select 1 from fin.gstr2b_row r where r.import_id = i.id and r.voucher_id = v.id and r.status in ('matched', 'mismatch'))
  order by v.date, v.id limit 2000
$$;

-- ------------------------------------------------------------ recurring invoices and bills (made as drafts; a person posts them)
create table if not exists fin.recurring (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  kind text not null check (kind in ('sales_invoice', 'purchase_bill')),
  party_id bigint,
  frequency text not null check (frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  next_date date not null,
  end_date date,
  due_days int not null default 30 check (due_days between 0 and 365),
  doc jsonb not null,
  active boolean not null default true,
  runs int not null default 0,
  last_run date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists recurring_org on fin.recurring (org_id, active, next_date);

create or replace function fin.recurring_from_voucher(p_voucher bigint, p_title text, p_freq text, p_next date, p_end date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v fin.voucher; d jsonb; r bigint;
begin
  select * into v from fin.voucher where id = p_voucher;
  if v.id is null or not fin.can_write(v.org_id) then raise exception 'Document not found'; end if;
  if v.kind not in ('sales_invoice', 'purchase_bill') then raise exception 'Only an invoice or a bill can repeat'; end if;
  if p_freq not in ('weekly', 'monthly', 'quarterly', 'yearly') then raise exception 'Choose how often it repeats'; end if;
  if p_next is null then raise exception 'Choose the first date'; end if;
  if p_end is not null and p_end < p_next then raise exception 'The end date is before the first date'; end if;
  select jsonb_build_object('kind', v.kind, 'party_id', v.party_id, 'narration', v.narration,
      'place_of_supply', t.place_of_supply, 'reverse_charge', coalesce(t.reverse_charge, false), 'itc', t.itc, 'invoice_type', t.invoice_type,
      'tds_apply', coalesce(t.tds_apply, false), 'tds_section', t.tds_section,
      'items', (select jsonb_agg(jsonb_build_object('description', i.description, 'account_id', i.account_id, 'qty', i.qty, 'rate', i.rate, 'tax_rate', i.tax_rate,
                  'hsn_sac', x.hsn_sac, 'uqc', x.uqc, 'category', x.category, 'rcm_rate', x.rcm_rate) order by i.line_no)
                from fin.voucher_item i left join fin.voucher_item_tax x on x.voucher_id = i.voucher_id and x.line_no = i.line_no where i.voucher_id = v.id))
    into d from (select 1) z left join fin.voucher_tax t on t.voucher_id = v.id;
  if d -> 'items' is null or d ->> 'items' is null then raise exception 'That document has no lines'; end if;
  insert into fin.recurring (org_id, title, kind, party_id, frequency, next_date, end_date, due_days, doc)
  values (v.org_id, left(p_title, 120), v.kind, v.party_id, p_freq, p_next, p_end, coalesce(v.due_date - v.date, 30), d) returning id into r;
  return r;
end $$;

create or replace function fin.recurring_set_active(p_id bigint, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare o uuid;
begin
  select org_id into o from fin.recurring where id = p_id;
  if o is null or not fin.can_write(o) then raise exception 'Not found'; end if;
  update fin.recurring set active = p_active where id = p_id;
end $$;

create or replace function fin.recurring_run(p_org uuid, p_as_of date) returns int
language plpgsql security definer set search_path = '' as $$
declare r fin.recurring; n int := 0; k int; d jsonb; step interval;
begin
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  for r in select * from fin.recurring where org_id = p_org and active and next_date <= p_as_of and (end_date is null or next_date <= end_date) order by id loop
    step := case r.frequency when 'weekly' then interval '7 days' when 'monthly' then interval '1 month' when 'quarterly' then interval '3 months' else interval '1 year' end;
    k := 0;
    while r.next_date <= p_as_of and (r.end_date is null or r.next_date <= r.end_date) and k < 12 loop
      d := r.doc || jsonb_build_object('date', r.next_date, 'due_date', r.next_date + r.due_days,
                                      'narration', left(coalesce(r.doc ->> 'narration', r.title), 200));
      perform fin.tax_save_document(p_org, d);
      r.next_date := (r.next_date + step)::date; r.runs := r.runs + 1; r.last_run := p_as_of; k := k + 1; n := n + 1;
    end loop;
    update fin.recurring set next_date = r.next_date, runs = r.runs, last_run = r.last_run,
           active = case when r.end_date is not null and r.next_date > r.end_date then false else active end where id = r.id;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------ cheque register
create table if not exists fin.cheque_print (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  bank_account_id bigint not null,
  cheque_no text not null check (cheque_no ~ '^[0-9]{1,12}$'),
  payee text not null check (length(payee) between 1 and 120),
  amount numeric(14, 2) not null check (amount > 0),
  cheque_date date not null,
  ac_payee boolean not null default true,
  voucher_id bigint,
  status text not null default 'printed' check (status in ('printed', 'void')),
  void_reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists cheque_print_no on fin.cheque_print (org_id, bank_account_id, cheque_no) where status = 'printed';

create or replace function fin.cheque_record(p_org uuid, p_bank bigint, p_no text, p_payee text, p_amount numeric, p_date date, p_ac_payee boolean, p_voucher bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r bigint;
begin
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  if not exists (select 1 from fin.bank_account where id = p_bank and org_id = p_org) then raise exception 'Bank account not found'; end if;
  if p_voucher is not null and not exists (select 1 from fin.voucher where id = p_voucher and org_id = p_org) then raise exception 'Payment not found'; end if;
  insert into fin.cheque_print (org_id, bank_account_id, cheque_no, payee, amount, cheque_date, ac_payee, voucher_id)
  values (p_org, p_bank, p_no, btrim(p_payee), p_amount, p_date, coalesce(p_ac_payee, true), p_voucher) returning id into r;
  return r;
exception when unique_violation then raise exception 'Cheque % is already recorded for this bank account', p_no;
end $$;

create or replace function fin.cheque_void(p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o uuid;
begin
  select org_id into o from fin.cheque_print where id = p_id;
  if o is null or not fin.can_write(o) then raise exception 'Not found'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Say why the cheque is void'; end if;
  update fin.cheque_print set status = 'void', void_reason = left(p_reason, 200) where id = p_id;
end $$;

-- ------------------------------------------------------------ row security, audit, grants
do $$
declare t text;
begin
  foreach t in array array['gstr2b_import', 'gstr2b_row', 'recurring', 'cheque_print'] loop
    execute format('alter table fin.%I enable row level security', t);
    execute format('drop policy if exists %I on fin.%I', t || '_read', t);
    execute format('create policy %I on fin.%I for select to authenticated using (fin.has_role(org_id, ''viewer''))', t || '_read', t);
    execute format('revoke all on fin.%I from anon, authenticated', t);
    execute format('grant select on fin.%I to authenticated', t);
    execute format('grant all on fin.%I to service_role', t);
    perform fin.audit_attach(('fin.' || t)::regclass);
    if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard(('fin.' || t)::regclass); end if;
  end loop;
end $$;
grant usage, select on all sequences in schema fin to authenticated, service_role;

revoke all on function fin.rpt_ageing(uuid, text, date), fin.party_statement(uuid, bigint, date, date), fin.rpt_cash_flow(uuid, date, date), fin.rpt_ratios(uuid, date, date),
  fin.gstr2b_match(bigint), fin.gstr2b_import(uuid, text, jsonb), fin.gstr2b_books_only(bigint), fin.recurring_from_voucher(bigint, text, text, date, date),
  fin.recurring_set_active(bigint, boolean), fin.recurring_run(uuid, date), fin.cheque_record(uuid, bigint, text, text, numeric, date, boolean, bigint),
  fin.cheque_void(bigint, text), fin._norm_inv(text) from public, anon, authenticated;
grant execute on function fin.rpt_ageing(uuid, text, date), fin.party_statement(uuid, bigint, date, date), fin.rpt_cash_flow(uuid, date, date), fin.rpt_ratios(uuid, date, date),
  fin.gstr2b_match(bigint), fin.gstr2b_import(uuid, text, jsonb), fin.gstr2b_books_only(bigint), fin.recurring_from_voucher(bigint, text, text, date, date),
  fin.recurring_set_active(bigint, boolean), fin.recurring_run(uuid, date), fin.cheque_record(uuid, bigint, text, text, numeric, date, boolean, bigint),
  fin.cheque_void(bigint, text) to authenticated, service_role;
grant execute on function fin._norm_inv(text) to service_role;

-- ------------------------------------------------------------ demo (built by the nightly rebuild, never by a migration)
create or replace function fin.demo_extend_zcompliance(p_org uuid, p_users jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  ua uuid := coalesce((p_users ->> 'accountant')::uuid, (p_users ->> 'head')::uuid);
  today date := fin.today(); per text := to_char(fin.today(), 'MMYYYY'); inv bigint; v1 bigint; v2 bigint; v3 bigint; p1 bigint; p2 bigint; p3 bigint; acct bigint; bk bigint; doc jsonb;
begin
  if not exists (select 1 from fin.demo_site where org_id = p_org) then return; end if;
  perform fin._demo_as(ua);
  select id into p1 from fin.party where org_id = p_org and name = 'Demo Stationers';
  select id into p2 from fin.party where org_id = p_org and name like 'Bright Labs%';
  select id into p3 from fin.party where org_id = p_org and name like 'Karnataka Power%';
  update fin.party set gstin = '29AABCD1234E1Z5' where id = p1;
  update fin.party set gstin = '27AABCB5678F1Z2' where id = p2;
  update fin.party set gstin = '29AABCK9012G1ZA' where id = p3;
  select id into acct from fin.account where org_id = p_org and code = '5240';
  -- three bills with the supplier's invoice number: one agrees with the portal, one differs in tax, one the portal does not show
  select fin.tax_save_document(p_org, jsonb_build_object('kind', 'purchase_bill', 'date', today, 'party_id', p1, 'reference', 'DS/2026/0141', 'itc', 'eligible',
    'items', jsonb_build_array(jsonb_build_object('description', 'Exercise books', 'account_id', acct, 'qty', 1, 'rate', 20000, 'tax_rate', 18, 'hsn_sac', '4820')))) into v1;
  perform fin.post_voucher(v1);
  select fin.tax_save_document(p_org, jsonb_build_object('kind', 'purchase_bill', 'date', today, 'party_id', p2, 'reference', 'BL-7788', 'itc', 'eligible', 'place_of_supply', '29',
    'items', jsonb_build_array(jsonb_build_object('description', 'Lab chemicals', 'account_id', acct, 'qty', 1, 'rate', 50000, 'tax_rate', 18, 'hsn_sac', '2815')))) into v2;
  perform fin.post_voucher(v2);
  select fin.tax_save_document(p_org, jsonb_build_object('kind', 'purchase_bill', 'date', today, 'party_id', p3, 'reference', 'KPS-9921', 'itc', 'eligible',
    'items', jsonb_build_array(jsonb_build_object('description', 'Generator service', 'account_id', acct, 'qty', 1, 'rate', 8000, 'tax_rate', 18, 'hsn_sac', '9987')))) into v3;
  perform fin.post_voucher(v3);
  doc := jsonb_build_object('data', jsonb_build_object('rtnprd', per, 'docdata', jsonb_build_object('b2b', jsonb_build_array(
    jsonb_build_object('ctin', '29AABCD1234E1Z5', 'trdnm', 'Demo Stationers', 'inv', jsonb_build_array(
      jsonb_build_object('inum', 'DS/2026/0141', 'dt', to_char(today, 'DD-MM-YYYY'), 'val', 23600, 'txval', 20000, 'cgst', 1800, 'sgst', 1800, 'igst', 0, 'cess', 0, 'itcavl', 'Y'))),
    jsonb_build_object('ctin', '27AABCB5678F1Z2', 'trdnm', 'Bright Labs Supplies', 'inv', jsonb_build_array(
      jsonb_build_object('inum', 'BL-7788', 'dt', to_char(today, 'DD-MM-YYYY'), 'val', 57000, 'txval', 50000, 'igst', 0, 'cgst', 3500, 'sgst', 3500, 'cess', 0, 'itcavl', 'Y'))),
    jsonb_build_object('ctin', '29AABCX3456H1Z1', 'trdnm', 'Metro Courier Services', 'inv', jsonb_build_array(
      jsonb_build_object('inum', 'MC-5521', 'dt', to_char(today, 'DD-MM-YYYY'), 'val', 2360, 'txval', 2000, 'cgst', 180, 'sgst', 180, 'igst', 0, 'cess', 0, 'itcavl', 'Y')))))));
  perform fin.gstr2b_import(p_org, 'demo-gstr2b.json', doc);
  -- a monthly invoice that repeats (due now, so the screen shows a draft waiting to be made)
  select id into inv from fin.voucher where org_id = p_org and kind = 'sales_invoice' and status = 'posted' order by id limit 1;
  if inv is not null then perform fin.recurring_from_voucher(inv, 'Canteen licence fee, monthly', 'monthly', today, null); end if;
  select id into bk from fin.bank_account where org_id = p_org order by id limit 1;
  if bk is not null then perform fin.cheque_record(p_org, bk, '000101', 'Demo Stationers', 14160, today, true, null); end if;
  perform fin._demo_as(null);
exception when others then
  perform fin._demo_as(null);
  raise;
end $$;
revoke all on function fin.demo_extend_zcompliance(uuid, jsonb) from public, anon, authenticated;
grant execute on function fin.demo_extend_zcompliance(uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
