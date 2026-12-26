-- 1085 Proof of an offline payment (bank transfer, UPI, cheque, cash deposit) uploaded by a student or parent in CampusTwin,
-- approved or refused by accounts staff in Eternity Finance. Approving records the money through the existing functions only
-- (public.fee_pay_bills where CampusTwin keeps the fees, fin.collect_fee where Finance keeps them).
-- While a proof is waiting, no late fee is added to its dues. Additive. Self-test: supabase/tests/1085_selftest.sql
begin;

create table if not exists fees.payment_proof (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school (id),
  org_id uuid not null,
  student_id bigint not null references public.student (id),
  source text not null check (source in ('ct', 'fin')),
  items jsonb not null check (jsonb_typeof(items) = 'array'),       -- [{ref, bill, title, open}]
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null,
  method text not null check (method in ('bank', 'upi', 'cheque', 'cash_deposit')),
  reference text not null,
  bank text,
  ref_key text not null,
  file_key text not null unique,
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'refused', 'withdrawn')),
  refuse_reason text,
  submitted_by uuid not null,
  submitted_at timestamptz not null default now(),
  decided_by uuid,
  decided_at timestamptz,
  receipt_id bigint,                                                -- fees.receipt_group (ct) or fin.fee_receipt (fin)
  receipt_no text,
  client_token uuid not null unique
);
-- the same reference cannot be waiting or approved twice in one institution
create unique index if not exists payment_proof_ref on fees.payment_proof (school_id, ref_key) where status in ('waiting', 'approved');
create index if not exists payment_proof_org on fees.payment_proof (org_id, status, submitted_at desc);
create index if not exists payment_proof_student on fees.payment_proof (student_id, submitted_at desc);
alter table fees.payment_proof enable row level security;
drop policy if exists tenant_isolation on fees.payment_proof;
create policy tenant_isolation on fees.payment_proof as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
-- read and written only through the functions below
revoke all on fees.payment_proof from public, anon, authenticated;

create or replace function fees.ref_norm(p text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(upper(coalesce(p, '')), '[^A-Z0-9]', '', 'g')
$$;

create or replace function fees.proof_waiting(p_source text, p_ref bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fees.payment_proof p, jsonb_array_elements(p.items) e
                  where p.status = 'waiting' and p.source = p_source and (e ->> 'ref')::bigint = p_ref)
$$;

-- a reference already on a recorded receipt (a UPI or bank reference anywhere in the institution; a cheque or challan of this student)
create or replace function fees.ref_on_receipt(p_school bigint, p_org uuid, p_student bigint, p_method text, p_reference text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fees.fee_payment f where f.school_id = p_school and f.status = 'valid' and not f.is_refund
                   and fees.ref_norm(f.reference) = fees.ref_norm(p_reference)
                   and (p_method in ('upi', 'bank') or f.student_id = p_student))
      or exists (select 1 from fin.fee_receipt r join fin.payer y on y.id = r.payer_id
                  where r.org_id = p_org and r.status = 'posted' and y.campus_school_id = p_school
                    and fees.ref_norm(r.reference) = fees.ref_norm(p_reference)
                    and (p_method in ('upi', 'bank') or y.campus_student_id = p_student))
$$;

-- the open dues of a student, by the number CampusTwin shows them under: what the student still has to pay (sponsor share off)
create or replace function fees.proof_dues(p_school bigint, p_student bigint)
returns table (bill bigint, ref bigint, title text, due_date date, open numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if fees.school_source(p_school) = 'fin' then
    return query select coalesce(d.ct_bill_id, -d.id), d.id, d.label, d.due_date, fin.fee_student_part(d.id)::numeric
      from fin.fee_demand d where d.payer_id = fees._fin_payer(p_school, p_student) and d.status = 'open';
  else
    return query select i.id, i.id, i.title, i.due_date, fees.student_part(i.id)
      from fees.fee_invoice i where i.student_id = p_student and i.school_id = p_school and i.status in ('due', 'part');
  end if;
end $$;

-- ------------------------------------------------------------ student and parent (CampusTwin)
create or replace function public.fee_proof_upload_ok(p_student bigint) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_org uuid;
begin
  if v_school is null or not coalesce(app.owns_student(p_student), false)
     or not exists (select 1 from public.student s where s.id = p_student and s.school_id = v_school) then return null; end if;
  v_org := fees._fin_org(v_school);
  -- only where the accounts staff have Eternity Finance to check it in
  if v_org is null or not fin.subscribed(v_org) or not fin.writable(v_org) then return null; end if;
  return v_school;
end $$;

create or replace function public.submit_fee_proof(p_student bigint, p_bills bigint[], p_amount numeric, p_paid_on date, p_method text,
  p_reference text, p_bank text, p_file_key text, p_token uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint; v_id bigint; v_items jsonb; v_n int; v_total numeric; v_norm text := fees.ref_norm(p_reference);
  v_bank text := nullif(left(btrim(coalesce(p_bank, '')), 80), ''); v_key text; v_prefix text;
  v_today date := (now() at time zone 'Asia/Kolkata')::date; v_busy text;
begin
  v_school := public.fee_proof_upload_ok(p_student);
  if v_school is null then raise exception 'Payment proof cannot be uploaded here. Ask the accounts office'; end if;
  if p_token is null then raise exception 'Please reload the page and try again'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fee_proof:' || p_student, 0));
  select id into v_id from fees.payment_proof where client_token = p_token and submitted_by = auth.uid();
  if v_id is not null then return v_id; end if;                     -- the same button pressed twice
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount > 100000000 then raise exception 'Enter the amount you paid'; end if;
  if p_method is null or p_method not in ('bank', 'upi', 'cheque', 'cash_deposit') then raise exception 'Choose how you paid'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 then raise exception 'Enter the date you paid'; end if;
  if length(v_norm) < 4 or length(btrim(p_reference)) > 40 then raise exception 'Enter the reference number from the proof'; end if;
  if p_method in ('cheque', 'cash_deposit') and v_bank is null then raise exception 'Enter the bank name'; end if;
  select case when u.slug is null then 'schools/' || s.slug else 'universities/' || u.slug || '/campuses/' || s.slug end || '/students/' || p_student || '/fee-proof/'
    into v_prefix from public.school s left join public.university u on u.id = s.university_id where s.id = v_school;
  if p_file_key is null or left(p_file_key, length(v_prefix)) <> v_prefix or substr(p_file_key, length(v_prefix) + 1) !~ '^[0-9a-f-]{36}\.(pdf|jpg|png)$' then
    raise exception 'Attach the proof as a PDF or a picture';
  end if;
  if p_bills is null or cardinality(p_bills) not between 1 and 50 or (select count(distinct x) from unnest(p_bills) x) <> cardinality(p_bills) then
    raise exception 'Choose the dues you paid';
  end if;
  select count(*), coalesce(sum(d.open), 0), jsonb_agg(jsonb_build_object('ref', d.ref, 'bill', d.bill, 'title', d.title, 'open', d.open) order by d.due_date, d.ref)
    into v_n, v_total, v_items from fees.proof_dues(v_school, p_student) d where d.bill = any (p_bills) and d.open > 0;
  if v_n <> cardinality(p_bills) then raise exception 'One of these dues is already paid. Reload the page'; end if;
  if p_amount > v_total then raise exception 'The amount is more than the Rs % due on what you chose', to_char(v_total, 'FM99,99,99,990.00'); end if;
  select e ->> 'title' into v_busy from jsonb_array_elements(v_items) e where fees.proof_waiting(fees.school_source(v_school), (e ->> 'ref')::bigint) limit 1;
  if v_busy is not null then raise exception 'A payment proof for % is already waiting', v_busy; end if;
  if (select count(*) from fees.payment_proof where student_id = p_student and status = 'waiting') >= 10 then
    raise exception 'Too many proofs are waiting. Wait for the accounts office';
  end if;
  v_key := case when p_method in ('upi', 'bank') then 'utr:' else p_method || ':' || fees.ref_norm(v_bank) || ':' end || v_norm;
  if exists (select 1 from fees.payment_proof where school_id = v_school and ref_key = v_key and status in ('waiting', 'approved'))
     or fees.ref_on_receipt(v_school, fees._fin_org(v_school), p_student, p_method, p_reference) then
    raise exception 'This reference number has already been used';
  end if;
  begin
    insert into fees.payment_proof (school_id, org_id, student_id, source, items, amount, paid_on, method, reference, bank, ref_key, file_key, submitted_by, client_token)
    values (v_school, fees._fin_org(v_school), p_student, fees.school_source(v_school), v_items, p_amount, p_paid_on, p_method, btrim(p_reference), v_bank, v_key, p_file_key, auth.uid(), p_token)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'This reference number or file has already been used';
  end;
  return v_id;
end $$;

create or replace function public.withdraw_fee_proof(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update fees.payment_proof set status = 'withdrawn', decided_at = now(), decided_by = auth.uid()
   where id = p_id and status = 'waiting' and school_id = public.current_school_id() and coalesce(app.owns_student(student_id), false);
  if not found then raise exception 'This proof has already been checked. Reload the page'; end if;
end $$;

create or replace function public.my_fee_proofs(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.current_school_id() is null or not coalesce(app.owns_student(p_student), false) then raise exception 'That student could not be found'; end if;
  return jsonb_build_object('can', public.fee_proof_upload_ok(p_student) is not null,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'paid_on', p.paid_on, 'method', p.method, 'reference', p.reference,
        'status', p.status, 'reason', p.refuse_reason, 'receipt_no', p.receipt_no, 'submitted_at', p.submitted_at,
        'bills', (select jsonb_agg((e ->> 'bill')::bigint) from jsonb_array_elements(p.items) e),
        'titles', (select jsonb_agg(e ->> 'title') from jsonb_array_elements(p.items) e)) order by p.id desc)
      from (select * from fees.payment_proof where student_id = p_student and school_id = public.current_school_id() and status <> 'withdrawn'
             order by id desc limit 50) p), '[]'::jsonb));
end $$;

create or replace function public.my_fee_proof_file(p_id bigint) returns text
language sql stable security definer set search_path = '' as $$
  select p.file_key from fees.payment_proof p
   where p.id = p_id and p.school_id = public.current_school_id() and coalesce(app.owns_student(p.student_id), false)
$$;

-- ------------------------------------------------------------ accounts staff (Eternity Finance)
create or replace function fin.proof_seen(p_org uuid, p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(fin.campus_limit(p_org) is null or p_school = any (fin.campus_limit(p_org)), false)
$$;

-- where CampusTwin keeps the fees, the money is entered as that campus's accounts office; where Finance keeps them, by a fee collector
create or replace function fin.proof_can_decide(p_org uuid, p_school bigint, p_source text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(fin._fee_collect(p_org) and fin.proof_seen(p_org, p_school)
    and (p_source = 'fin' or (app.is_finance() and public.current_school_id() = p_school)), false)
$$;

create or replace function fin.proof_list(p_org uuid, p_waiting boolean default true) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(fin._fee_read(p_org), false) then raise exception 'You cannot see fee records'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'student', s.full_name, 'admission_no', s.admission_no, 'campus', sc.name,
      'amount', p.amount, 'paid_on', p.paid_on, 'method', p.method, 'reference', p.reference, 'bank', p.bank, 'status', p.status,
      'reason', p.refuse_reason, 'receipt_no', p.receipt_no, 'submitted_at', p.submitted_at, 'source', p.source,
      'can_decide', fin.proof_can_decide(p_org, p.school_id, p.source),
      'titles', (select jsonb_agg(e ->> 'title') from jsonb_array_elements(p.items) e),
      'open_now', case when p.status = 'waiting' then
          (select coalesce(sum(d.open), 0) from fees.proof_dues(p.school_id, p.student_id) d
            where d.ref in (select (e ->> 'ref')::bigint from jsonb_array_elements(p.items) e)) end)
      order by case when p.status = 'waiting' then p.id else -p.id end)
    from (select * from fees.payment_proof x where x.org_id = p_org and (x.status = 'waiting') = p_waiting and x.status <> 'withdrawn'
             and fin.proof_seen(p_org, x.school_id)
           order by case when p_waiting then x.id else -x.id end limit 200) p
    join public.student s on s.id = p.student_id join public.school sc on sc.id = p.school_id), '[]'::jsonb);
end $$;

create or replace function fin.proof_file(p_org uuid, p_id bigint) returns text
language sql stable security definer set search_path = '' as $$
  select p.file_key from fees.payment_proof p
   where p.id = p_id and p.org_id = p_org and coalesce(fin._fee_read(p_org), false) and fin.proof_seen(p_org, p.school_id)
$$;

create or replace function fin.proof_refuse(p_org uuid, p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare p fees.payment_proof;
begin
  select * into p from fees.payment_proof where id = p_id and org_id = p_org for update;
  if p.id is null or not coalesce(fin._fee_collect(p_org), false) or not fin.proof_seen(p_org, p.school_id) then raise exception 'You cannot refuse this proof'; end if;
  if p.status <> 'waiting' then raise exception 'This proof has already been checked'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Write why it is refused'; end if;
  update fees.payment_proof set status = 'refused', refuse_reason = left(btrim(p_reason), 300), decided_by = auth.uid(), decided_at = now() where id = p_id;
end $$;

-- step 1 of approving: lock the proof and its dues, check them, and say what to record. Writes nothing.
create or replace function app.fee_proof_claim(p_org uuid, p_id bigint, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p fees.payment_proof; v_refs bigint[]; v_open numeric; v_split jsonb; v_lines bigint[]; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_date date; v_payer bigint;
begin
  select * into p from fees.payment_proof where id = p_id and org_id = p_org for update;
  if p.id is null or not fin.proof_can_decide(p_org, p.school_id, p.source) then
    if p.id is not null and p.source = 'ct' and coalesce(fin._fee_collect(p_org), false) then
      raise exception 'Approve this signed in as the accounts office of that campus (its fees are still kept in CampusTwin)';
    end if;
    raise exception 'You cannot approve this proof';
  end if;
  if p.status <> 'waiting' then raise exception 'This proof has already been checked'; end if;
  if p_amount is null or round(p_amount, 2) <> p.amount then raise exception 'The amount entered is not the amount on the proof. Refuse it if the amount is wrong'; end if;
  if fees.school_source(p.school_id) <> p.source then raise exception 'The fee books of this campus have moved since this was sent. Refuse it and ask for it again'; end if;
  select array_agg((e ->> 'ref')::bigint) into v_refs from jsonb_array_elements(p.items) e;
  if p.source = 'fin' then
    v_payer := fees._fin_payer(p.school_id, p.student_id);
    perform fin._fee_lock_payer(p_org, v_payer);
  else
    perform 1 from fees.fee_invoice i where i.id = any (v_refs) order by i.id for update;
  end if;
  select coalesce(sum(d.open), 0) into v_open from fees.proof_dues(p.school_id, p.student_id) d where d.ref = any (v_refs);
  if p.amount > v_open then
    raise exception 'Some of these dues were paid meanwhile: only Rs % is still due. Refuse it and tell the payer', to_char(v_open, 'FM99,99,99,990.00');
  end if;
  if fees.ref_on_receipt(p.school_id, p.org_id, p.student_id, p.method, p.reference) then raise exception 'This reference number is already on a receipt'; end if;
  if p.source = 'ct' then
    -- oldest due first over the chosen dues
    select jsonb_agg(jsonb_build_object('invoice_id', x.ref, 'amount', x.part) order by x.due_date, x.ref) into v_split from (
      select d.ref, d.due_date, least(d.open, greatest(0, p.amount - (sum(d.open) over (order by d.due_date, d.ref) - d.open))) part
        from fees.proof_dues(p.school_id, p.student_id) d where d.ref = any (v_refs) and d.open > 0) x where x.part > 0;
    v_date := case when p.paid_on >= v_today - (fees.settings_of(p.school_id)).backdate_days or fees.is_approver() then p.paid_on else v_today end;
  else
    select array_agg(l.id) into v_lines from fin.fee_demand_line l where l.demand_id = any (v_refs) and l.balance > 0;
    v_date := case when fin._fee_setup(p_org) then p.paid_on else v_today end;
  end if;
  return jsonb_build_object('source', p.source, 'student', p.student_id, 'payer', v_payer, 'amount', p.amount, 'method', p.method,
    'reference', p.reference, 'bank', p.bank, 'date', v_date, 'paid_on', p.paid_on, 'split', v_split, 'lines', to_jsonb(v_lines),
    'note', 'Payment proof ' || p.id || ', paid on ' || to_char(p.paid_on, 'DD Mon YYYY') || case p.method when 'cash_deposit' then ', cash deposited in ' || p.bank else '' end);
end $$;

-- step 2: close the proof against the receipt made in this same transaction (anything else is refused)
create or replace function app.fee_proof_done(p_org uuid, p_id bigint, p_receipt bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare p fees.payment_proof; v_no text;
begin
  select * into p from fees.payment_proof where id = p_id and org_id = p_org for update;
  if p.id is null or p.status <> 'waiting' or not fin.proof_can_decide(p_org, p.school_id, p.source) then raise exception 'You cannot approve this proof'; end if;
  if p.source = 'ct' then
    select g.receipt_no into v_no from fees.receipt_group g
     where g.id = p_receipt and g.school_id = p.school_id and g.student_id = p.student_id and g.amount = p.amount and g.txid = txid_current()
       and (select coalesce(sum(f.amount), 0) from fees.fee_payment f where f.group_id = g.id) = p.amount;
  else
    select r.number into v_no from fin.fee_receipt r join fin.payer y on y.id = r.payer_id
     where r.id = p_receipt and r.org_id = p_org and y.campus_student_id = p.student_id and y.campus_school_id = p.school_id
       and r.amount = p.amount and r.allocated = p.amount and r.created_at = now();
  end if;
  if v_no is null then raise exception 'The receipt does not match the proof; nothing was recorded'; end if;
  update fees.payment_proof set status = 'approved', receipt_id = p_receipt, receipt_no = v_no, decided_by = auth.uid(), decided_at = now() where id = p_id;
  return v_no;
end $$;

-- security invoker on purpose: fees.payment_guard must see the signed-in cashier, as at the counter
create or replace function fin.proof_approve(p_org uuid, p_id bigint, p_amount numeric) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare c jsonb; v_receipt bigint; v_no text;
begin
  c := app.fee_proof_claim(p_org, p_id, p_amount);
  if c ->> 'source' = 'ct' then
    v_receipt := (public.fee_pay_bills((c ->> 'student')::bigint, (c ->> 'amount')::numeric,
        case c ->> 'method' when 'upi' then 'upi' when 'cheque' then 'cheque' else 'bank' end,
        (c ->> 'date')::date, c ->> 'reference', c ->> 'note', c -> 'split') ->> 'group_id')::bigint;
  else
    v_receipt := fin.collect_fee(p_org, (c ->> 'payer')::bigint, (c ->> 'amount')::numeric,
        case c ->> 'method' when 'upi' then 'upi' when 'cheque' then 'cheque' else 'neft' end,
        (c ->> 'date')::date, c ->> 'reference', null,
        case when c ->> 'method' = 'cheque' then c ->> 'reference' end, c ->> 'bank',
        case when c ->> 'method' = 'cheque' then (c ->> 'paid_on')::date end, null,
        (select array_agg(x::bigint) from jsonb_array_elements_text(c -> 'lines') x), c ->> 'note');
  end if;
  v_no := app.fee_proof_done(p_org, p_id, v_receipt);
  return jsonb_build_object('receipt_no', v_no, 'receipt_id', v_receipt);
end $$;

-- ------------------------------------------------------------ no late fee while a proof waits
create function pg_temp.patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $f$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $f$;
select pg_temp.patch('public.apply_late_fees(bigint)', 'and fees.student_part(i.id) > 0', 'and fees.student_part(i.id) > 0 and not fees.proof_waiting(''ct'', i.id)');
select pg_temp.patch('fin.assess_fines(uuid,bigint,date,boolean)', 'and d.due_date + fr.grace_days < v_date', 'and d.due_date + fr.grace_days < v_date and not fees.proof_waiting(''fin'', d.id)');

do $$
declare f text;
begin
  foreach f in array array[
    'fees.ref_norm(text)', 'fees.proof_waiting(text,bigint)', 'fees.ref_on_receipt(bigint,uuid,bigint,text,text)', 'fees.proof_dues(bigint,bigint)',
    'fin.proof_seen(uuid,bigint)', 'fin.proof_can_decide(uuid,bigint,text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.fee_proof_upload_ok(bigint)', 'public.submit_fee_proof(bigint,bigint[],numeric,date,text,text,text,text,uuid)',
    'public.withdraw_fee_proof(bigint)', 'public.my_fee_proofs(bigint)', 'public.my_fee_proof_file(bigint)',
    'fin.proof_list(uuid,boolean)', 'fin.proof_file(uuid,bigint)', 'fin.proof_refuse(uuid,bigint,text)', 'fin.proof_approve(uuid,bigint,numeric)',
    'app.fee_proof_claim(uuid,bigint,numeric)', 'app.fee_proof_done(uuid,bigint,bigint)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
