-- 0649 Fees: refund policy for a cancelled admission or withdrawal (colleges: UGC refund slabs by default, to be
-- confirmed against the current UGC notice). Per year the institution sets the last date of admission; the quote counts
-- the days from that date to the withdrawal and applies the slab: 15+ days before 100% (less a processing fee of at most
-- 5%, capped at Rs 5,000), up to the last date 90%, up to 15 days after 80%, up to 30 days after 50%, later 0%.
-- Refundable deposits (fee heads marked deposit) are returned in full. The quote is advice: the office then refunds each
-- bill through the normal refund step (with approval). Conditions check 03-fees-money.md, section 8.

create table if not exists fees.refund_policy (
  school_id bigint not null references public.school(id) on delete cascade,
  academic_year_id bigint not null,
  last_admission_date date not null,
  slabs jsonb not null default '[{"upto": -15, "pct": 100}, {"upto": 0, "pct": 90}, {"upto": 15, "pct": 80}, {"upto": 30, "pct": 50}]'::jsonb,
  processing_pct numeric(5,2) not null default 5 check (processing_pct between 0 and 100),
  processing_cap numeric(12,2) not null default 5000 check (processing_cap >= 0),
  updated_by uuid, updated_at timestamptz not null default now(),
  primary key (school_id, academic_year_id)
);
alter table fees.refund_policy enable row level security;
drop policy if exists refund_policy_read on fees.refund_policy;
create policy refund_policy_read on fees.refund_policy for select to authenticated
  using (school_id = (select public.current_school_id()) and (select app.is_finance() or app.is_admin_scope() or app.is_management()));
revoke all on fees.refund_policy from anon, authenticated;
grant select on fees.refund_policy to authenticated;
drop trigger if exists trg_log_change on fees.refund_policy;
create trigger trg_log_change after insert or delete or update on fees.refund_policy for each row execute function public.log_change('Refund policy');

create or replace function public.fee_refund_policy_set(p_last_date date, p_slabs jsonb default null, p_processing_pct numeric default null, p_processing_cap numeric default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint;
begin
  if not fees.is_approver() then raise exception 'Only the principal or the finance head can set the refund policy'; end if;
  select id into v_year from public.academic_year where school_id = v_school and is_current limit 1;
  if v_year is null then raise exception 'No academic year is set as current'; end if;
  if p_last_date is null then raise exception 'Enter the last date of admission'; end if;
  if p_slabs is not null and (jsonb_typeof(p_slabs) <> 'array' or exists (
       select 1 from jsonb_array_elements(p_slabs) e where jsonb_typeof(e -> 'upto') <> 'number' or (e ->> 'pct')::numeric not between 0 and 100)) then
    raise exception 'Each slab needs "upto" (days from the last date of admission) and "pct" (0 to 100)';
  end if;
  insert into fees.refund_policy (school_id, academic_year_id, last_admission_date, slabs, processing_pct, processing_cap, updated_by)
  values (v_school, v_year, p_last_date, coalesce(p_slabs, '[{"upto": -15, "pct": 100}, {"upto": 0, "pct": 90}, {"upto": 15, "pct": 80}, {"upto": 30, "pct": 50}]'::jsonb),
          coalesce(p_processing_pct, 5), coalesce(p_processing_cap, 5000), auth.uid())
  on conflict (school_id, academic_year_id) do update set last_admission_date = excluded.last_admission_date,
    slabs = coalesce(p_slabs, fees.refund_policy.slabs), processing_pct = coalesce(p_processing_pct, fees.refund_policy.processing_pct),
    processing_cap = coalesce(p_processing_cap, fees.refund_policy.processing_cap), updated_by = auth.uid(), updated_at = now();
end $$;

-- What the policy gives back to a student withdrawing on a day, bill by bill.
create or replace function public.fee_refund_quote(p_student bigint, p_withdraw_on date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint; pol fees.refund_policy; v_on date := coalesce(p_withdraw_on, (now() at time zone 'Asia/Kolkata')::date);
  v_days int; v_pct numeric := 0; v_paid numeric; v_dep numeric; v_fee_paid numeric; v_proc numeric := 0; v_bills jsonb;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office can see refund quotes'; end if;
  select id into v_year from public.academic_year where school_id = v_school and is_current limit 1;
  select * into pol from fees.refund_policy where school_id = v_school and academic_year_id = v_year;
  if pol.school_id is null then raise exception 'Set the refund policy (last date of admission) for this year first'; end if;
  v_days := v_on - pol.last_admission_date;
  select coalesce((select (e ->> 'pct')::numeric from jsonb_array_elements(pol.slabs) e where v_days <= (e ->> 'upto')::int
                   order by (e ->> 'upto')::int limit 1), 0) into v_pct;
  with b as (
    select i.id, i.title, fees._net(i.id) paid,
           least(fees._net(i.id), coalesce((select sum(l.amount) from fees.fee_invoice_line l join fees.fee_head h on h.id = l.fee_head_id
                                             where l.invoice_id = i.id and h.is_deposit and not l.waived), 0)) deposit
      from fees.fee_invoice i
     where i.student_id = p_student and i.school_id = v_school and i.academic_year_id = v_year and i.status <> 'cancelled')
  select coalesce(sum(paid), 0), coalesce(sum(deposit), 0),
         coalesce(jsonb_agg(jsonb_build_object('invoice_id', id, 'title', title, 'paid', paid, 'deposit', deposit,
                                               'refund', round(deposit + (paid - deposit) * v_pct / 100, 2)) order by id) filter (where paid > 0), '[]'::jsonb)
    into v_paid, v_dep, v_bills from b;
  v_fee_paid := v_paid - v_dep;
  if v_pct >= 100 then v_proc := least(round(v_fee_paid * pol.processing_pct / 100, 2), pol.processing_cap); end if;
  return jsonb_build_object('withdraw_on', v_on, 'last_admission_date', pol.last_admission_date, 'days_from_last_date', v_days,
    'percent', v_pct, 'paid', v_paid, 'deposits', v_dep, 'processing_fee', v_proc,
    'refund', greatest(round(v_dep + v_fee_paid * v_pct / 100 - v_proc, 2), 0), 'bills', v_bills,
    'note', 'Refund each bill with Refund (approval needed). Take the processing fee off the largest bill.');
end $$;
revoke all on function public.fee_refund_policy_set(date, jsonb, numeric, numeric), public.fee_refund_quote(bigint, date) from public, anon;
grant execute on function public.fee_refund_policy_set(date, jsonb, numeric, numeric), public.fee_refund_quote(bigint, date) to authenticated;

notify pgrst, 'reload schema';
