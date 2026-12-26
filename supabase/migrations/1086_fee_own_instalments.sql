-- 1086 Own instalment dates for one student: accounts staff split what is still owed on one due into parts with their own dates,
-- with a reason and who approved. The due's date follows the earliest unpaid part, so overdue lists, late fee and reminders
-- follow the new dates. No money is written. Additive. Self-test: supabase/tests/1086_selftest.sql
begin;

create table if not exists fees.own_instalment (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  school_id bigint,                                          -- null: a payer of Finance-only books
  source text not null check (source in ('ct', 'fin')),
  ref bigint not null,                                       -- fees.fee_invoice (ct) or fin.fee_demand (fin)
  student_id bigint,
  owed numeric(12,2) not null check (owed > 0),
  late_base numeric(12,2) not null default 0,
  original_due date not null,
  parts jsonb not null,                                      -- [{date, amount}] in date order
  reason text not null,
  approved_by text not null,
  recorded_by uuid not null,
  created_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'replaced', 'ended')),
  ended_by uuid,
  ended_at timestamptz,
  end_reason text
);
create unique index if not exists own_instalment_live on fees.own_instalment (source, ref) where status = 'active';
create index if not exists own_instalment_org on fees.own_instalment (org_id, status);
create index if not exists own_instalment_student on fees.own_instalment (student_id) where status = 'active';
alter table fees.own_instalment enable row level security;
drop policy if exists tenant_isolation on fees.own_instalment;
create policy tenant_isolation on fees.own_instalment as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
revoke all on fees.own_instalment from public, anon, authenticated;

-- what the student still owes on the due now, and the late fee lines on it (CampusTwin bills; Finance bills a fine separately)
create or replace function fees.own_open(p_source text, p_ref bigint) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(case when p_source = 'ct'
    then (select case when i.status in ('due', 'part') then fees.student_part(i.id) else 0 end from fees.fee_invoice i where i.id = p_ref)
    else (select case when d.status = 'open' then fin.fee_student_part(d.id) else 0 end from fin.fee_demand d where d.id = p_ref) end, 0)
$$;
create or replace function fees.own_late(p_source text, p_ref bigint) returns numeric
language sql stable security definer set search_path = '' as $$
  select case when p_source = 'ct'
    then (select coalesce(sum(l.amount), 0) from fees.fee_invoice_line l where l.invoice_id = p_ref and l.kind = 'late_fee' and not l.waived)
    else 0 end
$$;
-- how much of the scheduled sum has been settled (payments and waivers go to the earliest part first)
create or replace function fees.own_settled(s fees.own_instalment) returns numeric
language sql stable security definer set search_path = '' as $$
  select least(s.owed, greatest(0, s.owed + fees.own_late(s.source, s.ref) - s.late_base - fees.own_open(s.source, s.ref)))
$$;
create or replace function fees.own_next(s fees.own_instalment, out next_date date, out next_amount numeric)
language sql stable security definer set search_path = '' as $$
  select x.d, x.cum - fees.own_settled(s) from (
    select (e ->> 'date')::date d, sum((e ->> 'amount')::numeric) over (order by o) cum, o
      from jsonb_array_elements(s.parts) with ordinality t(e, o)) x
   where x.cum > fees.own_settled(s) order by x.o limit 1
$$;
create or replace function fees.own_parts(s fees.own_instalment) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('date', x.d, 'amount', x.a, 'paid', least(x.a, greatest(0, fees.own_settled(s) - (x.cum - x.a)))) order by x.o)
    from (select (e ->> 'date')::date d, (e ->> 'amount')::numeric a, sum((e ->> 'amount')::numeric) over (order by o) cum, o
            from jsonb_array_elements(s.parts) with ordinality t(e, o)) x
$$;

-- move the due's date to the earliest unpaid part
create or replace function fees.own_apply(p_source text, p_ref bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s fees.own_instalment; v date;
begin
  select * into s from fees.own_instalment where source = p_source and ref = p_ref and status = 'active';
  if s.id is null then return; end if;
  v := (fees.own_next(s)).next_date;
  if v is null then return; end if;
  if p_source = 'ct' then
    update fees.fee_invoice set due_date = v where id = p_ref and due_date is distinct from v;
  else
    update fin.fee_demand set due_date = v where id = p_ref and due_date is distinct from v;
    update fin.fee_demand_line set due_date = v where demand_id = p_ref and due_date is distinct from v;
  end if;
end $$;
create or replace function fees.own_bill_changed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform fees.own_apply(tg_argv[0], new.id);
  return null;
end $$;
drop trigger if exists own_instalment_follow on fees.fee_invoice;
create trigger own_instalment_follow after update of amount, paid_amount, status on fees.fee_invoice
  for each row when (old.amount is distinct from new.amount or old.paid_amount is distinct from new.paid_amount or old.status is distinct from new.status)
  execute function fees.own_bill_changed('ct');
drop trigger if exists own_instalment_follow on fin.fee_demand;
create trigger own_instalment_follow after update of paid, waived, concession on fin.fee_demand
  for each row when (old.paid is distinct from new.paid or old.waived is distinct from new.waived or old.concession is distinct from new.concession)
  execute function fees.own_bill_changed('fin');

-- for the readers of the combined bill view: what is due by the next date, and what of it is overdue before a date
create or replace function fees.bill_due_now(p_source text, p_id bigint, p_demand bigint) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select (fees.own_next(s)).next_amount from fees.own_instalment s
                    where s.status = 'active' and s.source = p_source and s.ref = case when p_source = 'fin' then p_demand else p_id end),
                  fees.bill_part(p_source, p_id, p_demand))
$$;
create or replace function fees.bill_overdue(p_source text, p_id bigint, p_demand bigint, p_open numeric, p_before date) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select greatest(0, (select coalesce(sum((e ->> 'amount')::numeric), 0) from jsonb_array_elements(s.parts) e where (e ->> 'date')::date < p_before)
                                        - fees.own_settled(s))
                     from fees.own_instalment s where s.status = 'active' and s.source = p_source and s.ref = case when p_source = 'fin' then p_demand else p_id end),
                  p_open)
$$;

-- ------------------------------------------------------------ accounts staff (Eternity Finance)
create or replace function fin.own_inst_may(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(fin._fee_setup(p_org) or fin._fee_approve(p_org), false)
$$;

-- every due of these books with something left to pay, wherever its fees are kept
create or replace function fin.own_inst_dues(p_org uuid)
returns table (source text, ref bigint, school_id bigint, student_id bigint, name text, admission_no text, title text, due_date date, open numeric)
language sql stable security definer set search_path = '' as $$
  select 'ct'::text, i.id, i.school_id, i.student_id, st.full_name::text, st.admission_no::text, i.title, i.due_date, fees.student_part(i.id)
    from unnest(fin._link_my_schools(p_org)) m(sid)
    join fees.fee_invoice i on i.school_id = m.sid and i.status in ('due', 'part')
    join public.student st on st.id = i.student_id
   where fees.school_source(m.sid) = 'ct' and fin.proof_seen(p_org, m.sid)
  union all
  select 'fin', d.id, y.campus_school_id, y.campus_student_id, y.name, y.admission_no, d.label, d.due_date, fin.fee_student_part(d.id)::numeric
    from fin.fee_demand d join fin.payer y on y.id = d.payer_id
   where d.org_id = p_org and d.status = 'open' and d.kind <> 'fine'
     and (y.campus_school_id is null or fees.school_source(y.campus_school_id) = 'fin')
     and (fin.campus_limit(p_org) is null or y.campus_school_id = any (fin.campus_limit(p_org)))
$$;

create or replace function fin.own_inst_search(p_org uuid, p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v text := btrim(coalesce(p_q, ''));
begin
  if not fin.own_inst_may(p_org) then raise exception 'You cannot set instalment dates'; end if;
  if length(v) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.name, x.due_date, x.ref) from (
    select d.source, d.ref, d.name, d.admission_no, d.title, d.due_date, d.open,
           exists (select 1 from fees.own_instalment s where s.status = 'active' and s.source = d.source and s.ref = d.ref) scheduled
      from fin.own_inst_dues(p_org) d
     where d.open > 0 and (strpos(lower(d.name), lower(v)) > 0 or strpos(lower(d.admission_no), lower(v)) > 0)
     order by d.name, d.due_date limit 60) x), '[]'::jsonb);
end $$;

create or replace function fin.own_inst_list(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(fin._fee_read(p_org), false) then raise exception 'You cannot see fee records'; end if;
  return coalesce((select jsonb_agg(x.j order by x.id desc) from (
    select s.id, jsonb_build_object('id', s.id, 'name', coalesce(st.full_name, y.name), 'admission_no', coalesce(st.admission_no, y.admission_no),
             'title', coalesce(i.title, d.label), 'owed', s.owed, 'parts', fees.own_parts(s), 'reason', s.reason, 'approved_by', s.approved_by,
             'created_at', s.created_at, 'left', fees.own_open(s.source, s.ref)) j
      from fees.own_instalment s
      left join fees.fee_invoice i on s.source = 'ct' and i.id = s.ref
      left join fin.fee_demand d on s.source = 'fin' and d.id = s.ref
      left join public.student st on st.id = s.student_id
      left join fin.payer y on y.id = d.payer_id
     where s.org_id = p_org and s.status = 'active' and (s.school_id is null or fin.proof_seen(p_org, s.school_id))
     order by s.id desc limit 200) x), '[]'::jsonb);
end $$;

create or replace function fin.own_inst_set(p_org uuid, p_source text, p_ref bigint, p_parts jsonb, p_reason text, p_approved_by text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare t record; old fees.own_instalment; v_open numeric; v_sum numeric := 0; v_prev date; v_date date; v_amt numeric; e jsonb; v_parts jsonb := '[]'::jsonb;
        v_id bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_due date;
begin
  if not fin.own_inst_may(p_org) then raise exception 'You cannot set instalment dates'; end if;
  if not fin.writable(p_org) then raise exception 'Your plan has ended; the books are read only'; end if;
  if p_source not in ('ct', 'fin') or p_ref is null then raise exception 'That due could not be found'; end if;
  -- one at a time for one due (also stops a double click)
  if p_source = 'ct' then perform 1 from fees.fee_invoice i where i.id = p_ref for update;
  else perform 1 from fin.fee_demand d where d.id = p_ref and d.org_id = p_org for update; end if;
  select * into t from fin.own_inst_dues(p_org) x where x.source = p_source and x.ref = p_ref;
  if t.ref is null then raise exception 'That due could not be found or nothing is left to pay'; end if;
  v_open := t.open;
  if v_open <= 0 then raise exception 'Nothing is left to pay on this due'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Write the reason'; end if;
  if length(btrim(coalesce(p_approved_by, ''))) < 3 then raise exception 'Write who approved it'; end if;
  if jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) not between 1 and 24 then raise exception 'Enter between 1 and 24 parts'; end if;
  for e in select value from jsonb_array_elements(p_parts) with ordinality order by ordinality loop
    begin
      v_date := (e ->> 'date')::date; v_amt := (e ->> 'amount')::numeric;
    exception when others then raise exception 'Check the dates and amounts'; end;
    if v_date is null or v_amt is null or v_amt <= 0 or v_amt <> round(v_amt, 2) then raise exception 'Check the dates and amounts'; end if;
    if v_date < v_today or v_date > v_today + 1100 then raise exception 'Each date must be today or later'; end if;
    if v_prev is not null and v_date <= v_prev then raise exception 'Each part needs a later date than the one before'; end if;
    v_prev := v_date; v_sum := v_sum + v_amt;
    v_parts := v_parts || jsonb_build_object('date', v_date, 'amount', v_amt);
  end loop;
  if v_sum <> v_open then
    raise exception 'The parts add up to Rs %, but Rs % is owed', to_char(v_sum, 'FM99,99,99,990.00'), to_char(v_open, 'FM99,99,99,990.00');
  end if;
  select * into old from fees.own_instalment where source = p_source and ref = p_ref and status = 'active';
  if old.id is not null and old.parts = v_parts and old.owed = v_open then return old.id; end if;
  v_due := coalesce(old.original_due, t.due_date);
  if old.id is not null then
    update fees.own_instalment set status = 'replaced', ended_by = auth.uid(), ended_at = now() where id = old.id;
  end if;
  insert into fees.own_instalment (org_id, school_id, source, ref, student_id, owed, late_base, original_due, parts, reason, approved_by, recorded_by)
  values (p_org, t.school_id, p_source, p_ref, t.student_id, v_open, fees.own_late(p_source, p_ref), v_due, v_parts, left(btrim(p_reason), 300), left(btrim(p_approved_by), 120), auth.uid())
  returning id into v_id;
  perform set_config('fin.wok', p_org::text, true);
  perform fees.own_apply(p_source, p_ref);
  return v_id;
end $$;

create or replace function fin.own_inst_end(p_org uuid, p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare s fees.own_instalment;
begin
  select * into s from fees.own_instalment where id = p_id and org_id = p_org for update;
  if s.id is null or not fin.own_inst_may(p_org) or (s.school_id is not null and not fin.proof_seen(p_org, s.school_id)) then
    raise exception 'You cannot change these dates'; end if;
  if not fin.writable(p_org) then raise exception 'Your plan has ended; the books are read only'; end if;
  if s.status <> 'active' then raise exception 'These dates are no longer in use'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Write the reason'; end if;
  update fees.own_instalment set status = 'ended', ended_by = auth.uid(), ended_at = now(), end_reason = left(btrim(p_reason), 300) where id = p_id;
  perform set_config('fin.wok', p_org::text, true);
  if s.source = 'ct' then
    update fees.fee_invoice set due_date = s.original_due where id = s.ref;
  else
    update fin.fee_demand set due_date = s.original_due where id = s.ref;
    update fin.fee_demand_line set due_date = s.original_due where demand_id = s.ref;
  end if;
end $$;

-- ------------------------------------------------------------ the student and parent (CampusTwin), by the number the due is shown under
create or replace function public.my_fee_schedules(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.current_school_id() is null or not coalesce(app.owns_student(p_student), false) then raise exception 'That student could not be found'; end if;
  return coalesce((select jsonb_object_agg(case when s.source = 'ct' then s.ref else coalesce(d.ct_bill_id, -d.id) end, fees.own_parts(s))
      from fees.own_instalment s left join fin.fee_demand d on s.source = 'fin' and d.id = s.ref
     where s.student_id = p_student and s.status = 'active' and s.school_id = public.current_school_id()), '{}'::jsonb);
end $$;

-- ------------------------------------------------------------ late fee, reminders and overdue sums follow the new dates
create function pg_temp.patch(p_sig regprocedure, p_find text, p_repl text, p_times int default 1) returns void language plpgsql as $f$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> p_times then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $f$;
-- a late fee already charged is not reduced when a paid part moves the date on
select pg_temp.patch('public.apply_late_fees(bigint)', 'elsif not v_line.waived and v_line.amount <> v_want and v_want > 0 then',
  'elsif not v_line.waived and v_line.amount <> v_want and v_want > 0 and (v_want > v_line.amount or not exists (select 1 from fees.own_instalment oi where oi.status = ''active'' and oi.source = ''ct'' and oi.ref = inv.id)) then');
-- the reminder names the part that is due, not the whole balance
select pg_temp.patch('public.queue_fee_due_reminders()', 'sum(fees.bill_part(i.source, i.id, i.demand_id)) total', 'sum(fees.bill_due_now(i.source, i.id, i.demand_id)) total');
select pg_temp.patch('public.queue_fee_due_reminders()', 'to_char(fees.bill_part(i.source, i.id, i.demand_id), ''FM99,99,99,990.00'')',
  'to_char(fees.bill_due_now(i.source, i.id, i.demand_id), ''FM99,99,99,990.00'')');
select pg_temp.patch('public.overdue_fees(bigint,date)', 'sum(greatest(i.amount - coalesce(i.paid_amount, 0) - fees.bill_sponsor(i.source, i.id, i.demand_id), 0))',
  'sum(fees.bill_overdue(i.source, i.id, i.demand_id, greatest(i.amount - coalesce(i.paid_amount, 0) - fees.bill_sponsor(i.source, i.id, i.demand_id), 0), p_before))');

do $$
declare f text;
begin
  foreach f in array array[
    'fees.own_open(text,bigint)', 'fees.own_late(text,bigint)', 'fees.own_settled(fees.own_instalment)', 'fees.own_next(fees.own_instalment)',
    'fees.own_parts(fees.own_instalment)', 'fees.own_apply(text,bigint)', 'fees.own_bill_changed()', 'fees.bill_due_now(text,bigint,bigint)',
    'fees.bill_overdue(text,bigint,bigint,numeric,date)', 'fin.own_inst_may(uuid)', 'fin.own_inst_dues(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['fin.own_inst_search(uuid,text)', 'fin.own_inst_list(uuid)', 'fin.own_inst_set(uuid,text,bigint,jsonb,text,text)',
    'fin.own_inst_end(uuid,bigint,text)', 'public.my_fee_schedules(bigint)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
