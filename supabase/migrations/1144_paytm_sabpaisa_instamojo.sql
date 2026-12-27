-- 1144: Paytm, SabPaisa and Instamojo can be connected like Easebuzz or PayU: keys saved and tested, and used in test mode where
-- test mode is allowed. Nobody has paid through them yet, so none can be switched on for real payments.
--
-- THE ONE LIST is app.gateway_awaiting_trial() below. After CampusTwin has made a trial payment through a gateway, a small later
-- migration lifts it by taking its name out of that list. Nothing else needs to change in the database.
--
-- The three functions further down are the database's own current text with only the new gateway names added. The list of
-- providers on fin.gateway_setting is widened (every old value stays).

create or replace function app.gateway_awaiting_trial() returns text[]
language sql immutable set search_path = '' as $$ select array['paytm', 'sabpaisa', 'instamojo']::text[] $$;
revoke all on function app.gateway_awaiting_trial() from public, anon;

-- the same list for the settings pages, which show "Waiting for a trial payment by CampusTwin"
create or replace function public.gateways_awaiting_trial() returns text[]
language sql stable security definer set search_path = '' as $$ select app.gateway_awaiting_trial() $$;
revoke all on function public.gateways_awaiting_trial() from public, anon;
grant execute on function public.gateways_awaiting_trial() to authenticated, service_role;

-- every way of switching a gateway on writes active = true on one of these two tables
create or replace function app.gateway_trial_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.active and new.mode = 'live' and new.provider = any (app.gateway_awaiting_trial()) then
    raise exception 'Waiting for a trial payment by CampusTwin';
  end if;
  return new;
end $$;
revoke all on function app.gateway_trial_guard() from public, anon;
drop trigger if exists gateway_trial_guard on fees.payment_gateway;
create trigger gateway_trial_guard before insert or update on fees.payment_gateway for each row execute function app.gateway_trial_guard();
drop trigger if exists gateway_trial_guard on fin.gateway_setting;
create trigger gateway_trial_guard before insert or update on fin.gateway_setting for each row execute function app.gateway_trial_guard();

alter table fin.gateway_setting drop constraint if exists gateway_setting_v2_provider;
alter table fin.gateway_setting add constraint gateway_setting_v2_provider
  check (provider in ('test', 'razorpay', 'payu', 'cashfree', 'easebuzz', 'ccavenue', 'hdfc', 'paytm', 'sabpaisa', 'instamojo'));

CREATE OR REPLACE FUNCTION fin._gw_fields(p_provider text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select (case p_provider
    when 'razorpay' then '{"public": ["key_id"], "secret": ["key_secret", "webhook_secret"], "required": ["key_secret"]}'
    when 'payu'     then '{"public": ["key"], "secret": ["salt"], "required": ["salt"]}'
    when 'cashfree' then '{"public": ["app_id"], "secret": ["secret_key"], "required": ["secret_key"]}'
    when 'ccavenue' then '{"public": ["merchant_id", "access_code"], "secret": ["working_key"], "required": ["working_key"]}'
    when 'hdfc'     then '{"public": ["merchant_id", "reseller_id"], "secret": ["api_key"], "required": ["api_key"]}'
    when 'easebuzz' then '{"public": ["key"], "secret": ["salt"], "required": ["salt"]}'
    when 'paytm'    then '{"public": ["merchant_id"], "secret": ["merchant_key"], "required": ["merchant_key"]}'
    when 'sabpaisa' then '{"public": ["merchant_id"], "secret": ["api_key", "secret_key"], "required": ["api_key", "secret_key"]}'
    when 'instamojo' then '{"public": ["client_id"], "secret": ["client_secret"], "required": ["client_secret"]}'
    when 'test'     then '{"public": [], "secret": [], "required": []}'
  end)::jsonb
$function$;

CREATE OR REPLACE FUNCTION public.set_active_gateway(p_gateway bigint, p_connected text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); g fees.payment_gateway; d record;
begin
  if not app.owns_payments() then raise exception '%', app.payments_refusal(); end if;
  if p_gateway is not null then
    select * into g from fees.payment_gateway where id = p_gateway and school_id = v_school;
    if g.id is null then raise exception 'Unknown gateway'; end if;
    if g.provider not in ('test', 'razorpay', 'payu', 'cashfree', 'easebuzz', 'ccavenue', 'hdfc', 'paytm', 'sabpaisa', 'instamojo') then raise exception 'This gateway is not connected yet'; end if;
    if g.provider <> 'test' and g.secret_id is null then raise exception 'Save the gateway keys first'; end if;
    if g.provider = 'razorpay' and coalesce(g.config ->> 'key_id', '') = '' then raise exception 'Save the gateway keys first'; end if;
    if g.provider in ('payu', 'easebuzz') and coalesce(g.config ->> 'key', '') = '' then raise exception 'Save the gateway keys first'; end if;
    if g.provider = 'cashfree' and coalesce(g.config ->> 'app_id', '') = '' then raise exception 'Save the gateway keys first'; end if;
    if g.provider = 'ccavenue' and (coalesce(g.config ->> 'merchant_id', '') = '' or coalesce(g.config ->> 'access_code', '') = '') then raise exception 'Save the gateway keys first'; end if;
    if g.provider = 'hdfc' and (coalesce(g.config ->> 'merchant_id', '') = '' or coalesce(g.config ->> 'reseller_id', '') = '') then raise exception 'Save the gateway keys first'; end if;
    if g.provider in ('paytm', 'sabpaisa') and coalesce(g.config ->> 'merchant_id', '') = '' then raise exception 'Save the gateway keys first'; end if;
    if g.provider = 'instamojo' and coalesce(g.config ->> 'client_id', '') = '' then raise exception 'Save the gateway keys first'; end if;
    if g.mode = 'test' and not coalesce((select is_sample from public.school where id = v_school), false) then
      raise exception 'Test mode is for trying the gateway out: switch on the live gateway for parents';
    end if;
    if g.mode = 'live' then
      select * into d from public.policy_details(v_school);
      if coalesce(d.address, '') = '' or (coalesce(d.phone, '') = '' and coalesce(d.email, '') = '') then
        raise exception 'Fill the gateway application first (address and phone or email): your policy pages show them';
      end if;
    end if;
  end if;
  update fees.payment_gateway set active = false, updated_at = now() where school_id = v_school and active and id is distinct from p_gateway;
  if p_gateway is not null then update fees.payment_gateway set active = true, updated_at = now() where id = p_gateway; end if;
end $function$;

CREATE OR REPLACE FUNCTION fin.fee_ct_import(p_school bigint, p_limit integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid; v_run fin.fee_ct_run; v_state text; v_multi boolean; v_campus text; v_he boolean; v_ctx jsonb; v_acct uuid;
  v_ids bigint[]; v_left bigint; v_out jsonb := '{}'::jsonb; r record; v bigint; v2 bigint; v_name text; v_acc bigint; v_plan bigint; v_fy text;
  v_plans bigint[] := '{}'; v_js jsonb; v_sec text; v_scope text; v_recv bigint; v_bf bigint; v_par bigint; v_vouchers bigint[] := '{}';
  v_last int; v_chunk int; v_side numeric; v_lines jsonb; v_n int;
  sq_d regclass := pg_get_serial_sequence('fin.fee_demand', 'id')::regclass;
  sq_l regclass := pg_get_serial_sequence('fin.fee_demand_line', 'id')::regclass;
  sq_r regclass := pg_get_serial_sequence('fin.fee_receipt', 'id')::regclass;
  sq_a regclass := pg_get_serial_sequence('fin.fee_adjustment', 'id')::regclass;
  sq_t regclass := pg_get_serial_sequence('fin.fee_letter_request', 'id')::regclass;
  sq_o regclass := pg_get_serial_sequence('fin.fee_pay_order', 'id')::regclass;
begin
  if p_school is null or not exists (select 1 from public.school s where s.id = p_school) then raise exception 'Unknown school %', p_school; end if;
  if fees.school_source(p_school) = 'fin' and not exists (select 1 from fin.fee_ct_run x where x.school_id = p_school and x.switched_at is null) then
    raise exception 'School % already keeps its fees in Eternity Finance', p_school;
  end if;
  v_org := fin._fee_ct_org(p_school);
  if v_org is null then raise exception 'School % has no Finance books to bring its fees into (Finance Basic, or a route in Linked postings)', p_school; end if;
  if not (p_school = any (fin._link_my_schools(v_org))) then raise exception 'School % does not keep its fees in these books', p_school; end if;
  v_acct := core.account_of_org(v_org);
  select * into v_run from fin.fee_ct_run where school_id = p_school for update;
  if v_run.school_id is not null and (v_run.rolled_back_at is not null or v_run.org_id <> v_org) then
    if exists (select 1 from fin.fee_ct_map m where m.school_id = p_school) then
      raise exception 'School % still has records brought into other books; roll them back first', p_school;
    end if;
    delete from fin.fee_ct_run where school_id = p_school;
    v_run := null;
  end if;
  if v_run.school_id is null then
    insert into fin.fee_ct_run (school_id, org_id, books_state, vouchers_before, tb_before)
    values (p_school, v_org, fin._fee_ct_state(v_org, p_school), (select count(*) from fin.voucher x where x.org_id = v_org), fin._fee_ct_tb(v_org))
    returning * into v_run;
  end if;
  v_state := v_run.books_state;
  if v_state <> 'B' and not exists (select 1 from fin.settings s where s.org_id = v_org and s.receivable_account is not null) then
    raise exception 'These Finance books have no fees receivable account yet (Finance > Settings)';
  end if;
  v_multi := cardinality(fin._link_my_schools(v_org)) > 1;
  select s.name into v_campus from public.school s where s.id = p_school;
  v_he := coalesce(public.is_higher_ed(p_school), false);
  v_ctx := fees._as_system(v_org);
  perform set_config('fin.quiet', 'on', true);
  perform set_config('fin.ct_import', 'on', true);
  -- work tables (this transaction only)
  create temp table if not exists _lp (student_id bigint, adm text, nm text, left_on date, class_id bigint, class_name text, section_id bigint, section_name text,
      academic_year_id bigint, guardian_name text, phone text, email text, party_id bigint) on commit drop;
  create temp table if not exists _pm (student_id bigint primary key, payer_id bigint) on commit drop;
  create temp table if not exists _bi (ct_id bigint primary key, new_id bigint, payer_id bigint, student_id bigint, section_id bigint, academic_year_id bigint,
      title text, amount numeric, paid_amount numeric, due_date date, status text, created_at timestamptz, instalment_id bigint, inst_no smallint, class_id bigint,
      ct_kind text, src text, structure_id bigint) on commit drop;
  create temp table if not exists _sl (invoice_id bigint, ord integer, ct_line_id bigint, head_key text, gross numeric, concession numeric, waived numeric, whole boolean, new_id bigint) on commit drop;
  create temp table if not exists _hk (key text primary key, head_id bigint) on commit drop;
  create temp table if not exists _ru (unit_key text, group_id bigint, first_id bigint, ids bigint[], student_id bigint, number text, paid_on date, amount numeric,
      mode text, reference text, note text, status text, is_test boolean, received_by bigint, created_at timestamptz, cheque_status text, cleared_on date,
      rev_on date, rev_at timestamptz, rev_reason text, new_id bigint, payer_id bigint, num text, voucher_id bigint) on commit drop;
  create temp table if not exists _rf (ct_id bigint, student_id bigint, payer_id bigint, invoice_id bigint, amount numeric, paid_on date, receipt_no text, note text,
      created_at timestamptz, new_id bigint, voucher_id bigint) on commit drop;
  create temp table if not exists _lq (line_id bigint, payer_id bigint, want numeric, lend numeric) on commit drop;
  create temp table if not exists _rc (receipt_id bigint, payer_id bigint, advref numeric, c numeric, rend numeric) on commit drop;
  create temp table if not exists _lt (ct_id bigint, new_id bigint) on commit drop;
  create temp table if not exists _po (ct_id bigint, new_id bigint) on commit drop;
  create temp table if not exists _ob (party_id bigint, amt numeric(15,2), chunk int) on commit drop;
  if not exists (select 1 from fin.fee_settings f where f.org_id = v_org) then
    insert into fin.fee_settings (org_id, receipt_title) values (v_org, 'Fee receipt') on conflict (org_id) do nothing;
  end if;

  -- ------------------------------------------------ the school's set-up (each part only what is not brought in yet)
  -- fee heads
  for r in select h.id, btrim(h.name) nm, coalesce(h.is_active, true) act, coalesce(h.is_tuition, false) tu, coalesce(h.is_deposit, false) dep,
                  row_number() over (partition by lower(btrim(h.name)) order by h.id) dup
             from fees.fee_head h
            where h.school_id = p_school
              and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'head' and m.ct_id = h.id)
            order by h.id loop
    v := null;
    v_name := left(r.nm, 70) || case when r.dup > 1 then ' (' || r.dup || ')' else '' end;
    select x.id into v from fin.fee_head x where x.org_id = v_org and lower(x.name) = lower(v_name) and (x.kind = 'deposit') = r.dep and x.kind <> 'fine';
    if v is null and exists (select 1 from fin.fee_head x where x.org_id = v_org and lower(x.name) = lower(v_name)) then
      v_name := left(r.nm, 45) || ' (' || left(v_campus, 30) || ')';
      select x.id into v from fin.fee_head x where x.org_id = v_org and lower(x.name) = lower(v_name) and (x.kind = 'deposit') = r.dep and x.kind <> 'fine';
      if v is null and exists (select 1 from fin.fee_head x where x.org_id = v_org and lower(x.name) = lower(v_name)) then
        v_name := left(r.nm, 60) || ' #' || r.id;
      end if;
    end if;
    if v is null then
      v_acc := case when r.dep then fin._fee_ct_acct(v_org, 'head:' || r.id, '2160', 'Caution and refundable deposits', '2000', 'liability')
                    else fin._fee_ct_acct(v_org, 'head:' || r.id, '4100', 'Fee income', '4000', 'income') end;
      insert into fin.fee_head (org_id, name, kind, account_id, is_tuition, active)
      values (v_org, v_name, case when r.dep then 'deposit' else 'fee' end, v_acc, r.tu, r.act)
      returning id into v;
    end if;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'head', r.id, v);
  end loop;

  -- instalments: the plan of each academic year
  for r in select i.* from fees.fee_instalment i
            where i.school_id = p_school and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'instalment' and m.ct_id = i.id)
            order by i.academic_year_id, i.seq loop
    v_plan := fin._fee_year_plan(v_org, p_school, r.academic_year_id);
    v_plans := v_plans || v_plan;
    v := null;
    insert into fin.fee_year_plan_instalment (org_id, plan_id, no, label, due_date, percent)
    values (v_org, v_plan, r.seq, left(btrim(r.name), 60), r.due_date, r.share_pct)
    on conflict (plan_id, no) do nothing returning id into v;
    if v is null then select x.id into v from fin.fee_year_plan_instalment x where x.plan_id = v_plan and x.no = r.seq; end if;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'instalment', r.id, v);
  end loop;

  -- structures: one per academic year and class, a line per head
  for r in select fs.academic_year_id, fs.class_id from fees.fee_structure fs
            where fs.school_id = p_school and fs.amount > 0
              and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'structure' and m.ct_id = fs.id)
            group by fs.academic_year_id, fs.class_id order by 1, 2 loop
    v_plan := fin._fee_year_plan(v_org, p_school, r.academic_year_id);
    v_plans := v_plans || v_plan;
    v := null;
    select x.id into v from fin.fee_structure x
     where x.org_id = v_org and x.campus_school_id = p_school and x.academic_year_id = r.academic_year_id and x.campus_class_id = r.class_id;
    if v is null then
      select p.fy into v_fy from fin.fee_year_plan p where p.id = v_plan;
      insert into fin.fee_structure (org_id, name, fy, class_key, campus_school_id, campus_class_id, academic_year_id, plan_id)
      select v_org, left(btrim(c.name) || case when v_multi then ' (' || left(v_campus, 40) || ')' else '' end, 100), v_fy, left(btrim(c.name), 80),
             p_school, c.id, r.academic_year_id, v_plan
        from public.class c where c.id = r.class_id
      on conflict do nothing returning id into v;
      if v is null then
        insert into fin.fee_structure (org_id, name, fy, class_key, campus_school_id, campus_class_id, academic_year_id, plan_id)
        select v_org, left(btrim(c.name), 80) || ' #' || c.id, v_fy, left(btrim(c.name), 80), p_school, c.id, r.academic_year_id, v_plan
          from public.class c where c.id = r.class_id
        returning id into v;
      end if;
    end if;
    insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split)
    select v_org, v, m.fin_id, sum(fs.amount), bool_and(coalesce(h.charge, 'split') = 'split')
      from fees.fee_structure fs join fees.fee_head h on h.id = fs.fee_head_id
      join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'head' and m.ct_id = fs.fee_head_id
     where fs.school_id = p_school and fs.academic_year_id = r.academic_year_id and fs.class_id = r.class_id and fs.amount > 0
     group by m.fin_id
    on conflict (structure_id, head_id) do nothing;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'structure', fs.id, v from fees.fee_structure fs
     where fs.school_id = p_school and fs.academic_year_id = r.academic_year_id and fs.class_id = r.class_id and fs.amount > 0
    on conflict do nothing;
  end loop;
  for v in select distinct x from unnest(v_plans) x loop perform fin._fee_plan_copy(v); end loop;

  -- concession types as rules
  for r in select t.* from fees.fee_concession_type t
            where t.school_id = p_school and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'concession_type' and m.ct_id = t.id)
            order by t.id loop
    v := null;
    v_js := to_jsonb((select array_agg(distinct m.fin_id order by m.fin_id) from unnest(r.head_ids) hx join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'head' and m.ct_id = hx));
    -- the same rule brought in before (a school brought in again after a rollback) is reused
    select x.id into v from fin.concession_rule x
     where x.org_id = v_org and x.name in (left(btrim(r.name), 80), left(btrim(r.name), 45) || ' (' || left(v_campus, 30) || ')', left(btrim(r.name), 60) || ' #' || r.id)
       and x.pct is not distinct from case when r.kind = 'percent' then r.value end and x.per_year is not distinct from case when r.kind = 'amount' then r.value end
       and to_jsonb(x.head_ids) is not distinct from v_js and x.flat is null
     order by x.id limit 1;
    if v is null then
      v_name := left(btrim(r.name), 80);
      if exists (select 1 from fin.concession_rule x where x.org_id = v_org and x.name = v_name) then
        v_name := left(btrim(r.name), 45) || ' (' || left(v_campus, 30) || ')';
        if exists (select 1 from fin.concession_rule x where x.org_id = v_org and x.name = v_name) then v_name := left(btrim(r.name), 60) || ' #' || r.id; end if;
      end if;
      insert into fin.concession_rule (org_id, name, kind, pct, per_year, head_ids, approval_needed, active, auto_rule)
      values (v_org, v_name, case when r.auto_rule = 'sibling' then 'sibling' else 'other' end,
              case when r.kind = 'percent' then r.value end, case when r.kind = 'amount' then r.value end,
              (select array_agg(x::bigint order by x::bigint) from jsonb_array_elements_text(v_js) x),
              (fees.settings_of(p_school)).concession_approval, r.active, case when r.auto_rule = 'sibling' and not v_he then 'sibling' end)
      returning id into v;
    end if;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'concession_type', r.id, v);
  end loop;

  -- the late-fee rule as a fine rule (once: flat; per week or month: per day, the CampusTwin cap kept)
  if not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'late_rule' and m.ct_id = p_school) then
    for r in select lr.* from fees.fee_late_rule lr where lr.school_id = p_school and lr.amount > 0 loop
      v := fin._fee_ct_key_head(v_org, 'late_fee');
      v2 := null;
      insert into fin.fine_rule (org_id, name, head_id, mode, amount, grace_days, cap, active)
      values (v_org, left('Late fee (' || left(v_campus, 60) || ')', 80), v, case when r.kind = 'once' then 'flat' else 'per_day' end,
              case r.kind when 'once' then r.amount when 'per_week' then greatest(round(r.amount / 7, 2), 0.01) else greatest(round(r.amount / 30, 2), 0.01) end,
              r.grace_days, r.max_amount, r.enabled)
      on conflict do nothing returning id into v2;
      if v2 is null then select x.id into v2 from fin.fine_rule x where x.org_id = v_org and x.name = left('Late fee (' || left(v_campus, 60) || ')', 80); end if;
      insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'late_rule', p_school, v2);
    end loop;
  end if;

  -- refund policies (colleges and universities)
  for r in select rp.*, y.name yname, y.start_date from fees.refund_policy rp join public.academic_year y on y.id = rp.academic_year_id
            where rp.school_id = p_school
              and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'refund_policy' and m.ct_id = rp.academic_year_id) loop
    v := null;
    insert into fin.fee_refund_policy (org_id, campus_school_id, fy, last_admission_date, slabs, processing_pct, processing_cap, updated_by, updated_at)
    values (v_org, p_school, fin.fee_year_label(r.yname, r.start_date), r.last_admission_date, r.slabs, r.processing_pct, r.processing_cap, r.updated_by, r.updated_at)
    on conflict do nothing returning id into v;
    if v is null then
      select x.id into v from fin.fee_refund_policy x where x.org_id = v_org and x.campus_school_id = p_school and x.fy = fin.fee_year_label(r.yname, r.start_date);
    end if;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'refund_policy', r.academic_year_id, v);
  end loop;

  -- online payment gateways (keys copied into a vault secret of these books; switched on only when the books take no online payment yet)
  for r in select g.* from fees.payment_gateway g
            where g.school_id = p_school and g.provider in ('test', 'razorpay', 'payu', 'cashfree', 'easebuzz', 'ccavenue', 'hdfc', 'paytm', 'sabpaisa', 'instamojo')
              and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'gateway' and m.ct_id = g.id)
            order by g.id loop
    v := null;
    select x.id into v from fin.gateway_setting x where x.org_id = v_org and x.provider = r.provider and x.mode = r.mode;
    if v is null then
      insert into fin.gateway_setting (org_id, provider, mode, label, config, key_id, active, enabled)
      values (v_org, r.provider, r.mode, left(r.label, 60), coalesce(r.config, '{}'::jsonb),
              case when r.provider = 'razorpay' and coalesce(r.config ->> 'key_id', '') ~ ('^rzp_' || r.mode || '_[A-Za-z0-9]{6,40}$') then r.config ->> 'key_id' end,
              false, false)
      returning id into v;
      v_js := null;
      begin
        select ds.decrypted_secret::jsonb into v_js from vault.decrypted_secrets ds where ds.id = r.secret_id;
      exception when others then v_js := null;
      end;
      if v_js is not null and jsonb_typeof(v_js) = 'object' then
        update fin.gateway_setting
           set secret_id = vault.create_secret(v_js::text, 'finpay:' || v_org || ':' || v || ':' || gen_random_uuid(), 'Eternity Finance: payment gateway keys (from CampusTwin)'),
               hints = (select coalesce(jsonb_object_agg(e.key, right(e.value, 4)), '{}'::jsonb) from jsonb_each_text(v_js) e where coalesce(e.value, '') <> '')
         where id = v;
      end if;
      if r.active and not exists (select 1 from fin.gateway_setting x where x.org_id = v_org and x.active)
         and (r.provider <> 'test' or not exists (select 1 from unnest(fin._link_my_schools(v_org)) s join public.school sc on sc.id = s where not sc.is_sample)) then
        update fin.gateway_setting set active = true where id = v;
      end if;
    end if;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'gateway', r.id, v);
  end loop;

  -- ------------------------------------------------ the next students
  select coalesce(array_agg(z.id order by z.id), '{}') into v_ids from (
    select s.id from public.student s
     where s.school_id = p_school
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'student' and m.ct_id = s.id)
       and (app.student_on_roll(s.status)
            or exists (select 1 from fees.fee_invoice i where i.student_id = s.id and i.school_id = p_school)
            or exists (select 1 from fees.student_concession c where c.student_id = s.id and c.school_id = p_school)
            or exists (select 1 from fees.fee_letter_request l where l.student_id = s.id and l.school_id = p_school))
     order by s.id limit coalesce(greatest(p_limit, 1), 2147483647)) z;

  if cardinality(v_ids) > 0 then
    -- payers: the payer sync (on the rolls), then a payer marked left for a student who left with fee records
    perform fin._payer_sync(v_org, p_school, v_ids);
    perform set_config('fin.quiet', 'on', true);        -- the sync puts these back when it ends
    perform set_config('fin.system', '1', true);
    perform set_config('fin.wok', v_org::text, true);
    delete from _lp where true;
    insert into _lp
    select x.student_id, left(coalesce(nullif(x.admission_no, ''), 'ST-' || x.student_id), 40), left(coalesce(nullif(x.full_name, ''), 'Student ' || x.student_id), 120),
           x.left_on, x.class_id, left(x.class_name, 80), x.section_id, left(x.section_name, 40), x.academic_year_id, left(x.guardian_name, 120),
           case when char_length(x.phone) <= 20 then x.phone end, case when x.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then x.email end, null
      from public.link_fin_payer_rows(p_school, v_ids) x
     where not exists (select 1 from fin.payer p where p.org_id = v_org and p.campus_student_id = x.student_id);
    update _lp t set party_id = l.party_id
      from core.link_fin_party l join fin.party pt on pt.id = l.party_id and pt.org_id = v_org
     where l.org_id = v_org and l.source_ref = 'student:' || t.student_id and not exists (select 1 from fin.payer x where x.party_id = l.party_id);
    with need as (
      select t.student_id, t.phone, t.email, left(t.nm, 110) || ' (' || t.adm || ')' n1,
             left(t.nm, 80) || ' (' || t.adm || ', ' || left(coalesce(v_campus, 'campus'), 30) || ')' n2,
             left(t.nm, 80) || ' (' || t.adm || ', #' || t.student_id || ')' n3
        from _lp t where t.party_id is null),
    nm as (
      select need.*, case when not exists (select 1 from fin.party x where x.org_id = v_org and lower(x.name) = lower(need.n1)) then need.n1
                          when not exists (select 1 from fin.party x where x.org_id = v_org and lower(x.name) = lower(need.n2)) then need.n2
                          else need.n3 end pname
        from need),
    ins as (insert into fin.party (org_id, kind, name, phone, email) select v_org, 'customer', nm.pname, nm.phone, nm.email from nm returning id, name)
    update _lp t set party_id = ins.id from nm join ins on ins.name = nm.pname where nm.student_id = t.student_id;
    insert into fin.payer (org_id, party_id, admission_no, name, class_key, section, guardian_name, phone, email, status, left_on, left_reason,
                           source_product, source_ref, campus_school_id, campus_student_id, campus_class_id, campus_section_id, academic_year_id, campus_synced_at)
    select v_org, t.party_id,
           case when exists (select 1 from fin.payer x where x.org_id = v_org and coalesce(x.campus_school_id, 0) = p_school and x.admission_no = t.adm)
                then left(t.adm, 25) || '-' || t.student_id else t.adm end,
           t.nm, t.class_name, t.section_name, t.guardian_name, t.phone, t.email, 'left', coalesce(t.left_on, fin.today()), 'Left in CampusTwin before the move to Finance',
           'campustwin', 'student:' || t.student_id, p_school, t.student_id, t.class_id, t.section_id, t.academic_year_id, now()
      from _lp t where t.party_id is not null;
    if v_acct is not null then
      insert into core.link_fin_party (account_id, org_id, source_ref, party_id)
      select v_acct, v_org, 'student:' || t.student_id, t.party_id from _lp t where t.party_id is not null
      on conflict (org_id, source_ref) do nothing;
    end if;
    delete from _pm where true;
    insert into _pm select p.campus_student_id, p.id from fin.payer p where p.org_id = v_org and p.campus_school_id = p_school and p.campus_student_id = any (v_ids);
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) select v_org, p_school, 'payer', pm.student_id, pm.payer_id from _pm pm on conflict do nothing;
    if exists (select 1 from fees.fee_invoice i where i.school_id = p_school and i.student_id = any (v_ids) and not exists (select 1 from _pm where _pm.student_id = i.student_id)) then
      raise exception 'Some students with fee bills could not be made Finance payers (school %)', p_school;
    end if;

    -- bills
    delete from _bi where true;
    insert into _bi
    select i.id, nextval(sq_d), pm.payer_id, i.student_id, i.section_id, i.academic_year_id, i.title, i.amount, coalesce(i.paid_amount, 0), i.due_date, i.status,
           i.created_at, i.instalment_id, fi.seq, sec.class_id, bk.head_key, null, null
      from fees.fee_invoice i
      join _pm pm on pm.student_id = i.student_id
      left join fees.fee_instalment fi on fi.id = i.instalment_id
      left join public.section sec on sec.id = i.section_id
      left join fin._fee_ct_bill_kinds(p_school, v_ids) bk on bk.invoice_id = i.id
     where i.school_id = p_school and i.student_id = any (v_ids)
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'invoice' and m.ct_id = i.id)
       and not exists (select 1 from fin.fee_demand d where d.ct_bill_id = i.id);
    update _bi b set structure_id = st.id from fin.fee_structure st
     where b.instalment_id is not null and st.org_id = v_org and st.campus_school_id = p_school and st.academic_year_id = b.academic_year_id and st.campus_class_id = b.class_id;
    -- the source keys CampusTwin's cancellations and the opening-balance import look for (once per source)
    update _bi b set src = case when b.ct_kind = 'condonation' and b.title ~ '#[0-9]+$' then 'ct.condonation:' || substring(b.title from '#([0-9]+)$')
                                when b.ct_kind = 'opening' then 'opening:' || b.payer_id end
     where b.instalment_id is null and b.status <> 'cancelled';
    update _bi b set src = null
     where b.src is not null
       and (exists (select 1 from fin.fee_demand d where d.org_id = v_org and d.source_ref = b.src and d.status <> 'cancelled')
            or exists (select 1 from _bi x where x.src = b.src and x.ct_id < b.ct_id));

    delete from _sl where true;
    insert into _sl select s.*, nextval(sq_l) from fin._fee_ct_src_lines(p_school, v_ids) s where s.invoice_id in (select b.ct_id from _bi b);
    delete from _hk where true;
    for r in select distinct s.head_key from _sl s loop
      insert into _hk values (r.head_key, fin._fee_ct_key_head(v_org, r.head_key));
    end loop;

    insert into fin.fee_demand (id, org_id, payer_id, structure_id, instalment_no, kind, label, demand_date, due_date, gross, concession, waived, paid, status,
                                voucher_id, created_at, ct_bill_id, academic_year_id, campus_section_id, ct_kind, source_ref)
    overriding system value
    select b.new_id, v_org, b.payer_id, b.structure_id, case when b.structure_id is not null then b.inst_no end,
           case when b.instalment_id is not null then 'fee' else 'charge' end, left(coalesce(nullif(btrim(b.title), ''), 'Fees'), 200),
           (b.created_at at time zone 'Asia/Kolkata')::date, b.due_date, coalesce(t.g, 0), coalesce(t.c, 0), coalesce(t.w, 0), 0,
           case when b.status = 'cancelled' then 'cancelled' else 'open' end,
           lv.voucher_id, b.created_at, b.ct_id, b.academic_year_id, b.section_id, case when b.instalment_id is null then b.ct_kind end, b.src
      from _bi b
      left join (select s.invoice_id, sum(s.gross) g, sum(s.concession) c, sum(s.waived) w from _sl s group by s.invoice_id) t on t.invoice_id = b.ct_id
      left join lateral (select l.voucher_id from core.link_fin_voucher l join fin.voucher vv on vv.id = l.voucher_id and vv.org_id = v_org and vv.status = 'posted'
                          where v_state = 'L' and l.org_id = v_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_invoice'
                            and l.source_id = b.ct_id::text and l.part like 'inv:%'
                          order by l.id limit 1) lv on true;
    insert into fin.fee_demand_line (id, org_id, demand_id, payer_id, head_id, due_date, gross, concession, waived, paid)
    overriding system value
    select s.new_id, v_org, b.new_id, b.payer_id, hk.head_id, b.due_date, s.gross, s.concession, s.waived, 0
      from _sl s join _bi b on b.ct_id = s.invoice_id join _hk hk on hk.key = s.head_key;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'invoice', b.ct_id, b.new_id from _bi b
    union all
    select v_org, p_school, 'invoice_line', s.ct_line_id, s.new_id from _sl s where s.ct_line_id is not null;
    -- waivers: each waived line, and the scholarship credits (one row per scholarship line, or the part that fitted)
    insert into fin.fee_adjustment (org_id, kind, payer_id, demand_id, line_id, amount, reason, created_at)
    select v_org, 'waiver', b.payer_id, b.new_id, s.new_id, l.amount, fin._fee_ct_reason(l.waive_reason, 'Waived in CampusTwin'), b.created_at
      from fees.fee_invoice_line l join _bi b on b.ct_id = l.invoice_id join _sl s on s.ct_line_id = l.id
     where l.waived and l.kind <> 'concession' and l.amount > 0;
    with sch as (
      select l.invoice_id, l.id, l.amount, l.label, sum(l.amount) over (partition by l.invoice_id) tot
        from fees.fee_invoice_line l join _bi b on b.ct_id = l.invoice_id
       where l.kind = 'concession' and not l.waived and l.amount > 0 and (coalesce(l.label, '') like 'Scholarship: %' or coalesce(l.label, '') like 'Waived: %')),
    applied as (select s.invoice_id, coalesce(sum(s.waived) filter (where not s.whole), 0) amt from _sl s group by s.invoice_id),
    x as (
      select distinct on (sch.invoice_id, case when ap.amt = sch.tot then sch.id else 0 end) sch.*, ap.amt
        from sch join applied ap on ap.invoice_id = sch.invoice_id
       where ap.amt > 0
       order by sch.invoice_id, case when ap.amt = sch.tot then sch.id else 0 end, sch.id)
    insert into fin.fee_adjustment (org_id, kind, payer_id, demand_id, amount, reason, created_at)
    select v_org, 'waiver', b.payer_id, b.new_id, case when x.amt = x.tot then x.amount else x.amt end, fin._fee_ct_reason(x.label, 'Scholarship'), b.created_at
      from x join _bi b on b.ct_id = x.invoice_id;

    -- receipts: one per combined receipt or receipt row
    delete from _ru where true;
    insert into _ru
    select u.*, nextval(sq_r), pm.payer_id, null, null
      from fin._fee_ct_src_units(p_school, v_ids) u join _pm pm on pm.student_id = u.student_id
     where not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'payment' and m.ct_id = u.first_id);
    update _ru u set num = case when exists (select 1 from fin.fee_receipt x where x.org_id = v_org and x.number = u.number)
                                then left(u.number, 30) || '/' || p_school else u.number end;
    if v_state = 'L' then
      update _ru u set voucher_id = (
        select l.voucher_id from core.link_fin_voucher l join fin.voucher vv on vv.id = l.voucher_id and vv.org_id = v_org and vv.status in ('posted', 'cancelled')
         where l.org_id = v_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_payment' and l.source_id = u.first_id::text and l.part = 'receipt'
           and not exists (select 1 from fin.fee_receipt x where x.voucher_id = l.voucher_id)
         order by l.id limit 1);
    end if;
    insert into fin.fee_receipt (id, org_id, payer_id, voucher_id, number, receipt_date, amount, mode, reference, account_id, cashier_id, allocated, adv_refunded,
                                 status, cancel_reason, narration, created_at)
    overriding system value
    select u.new_id, v_org, u.payer_id, u.voucher_id, u.num, u.paid_on, u.amount, fin._fee_ct_mode(u.mode), left(u.reference, 80), null, fin._fee_ct_user(u.received_by),
           0, 0, case u.status when 'cancelled' then 'cancelled' when 'bounced' then 'bounced' else 'posted' end,
           case when u.status <> 'valid' then fin._fee_ct_reason(u.rev_reason, 'Cancelled in CampusTwin') end,
           nullif(left(concat_ws('. ', case when u.is_test then 'TEST payment: no money was received' end,
                                 case when u.group_id is not null then 'Receipts ' || (select string_agg(p.receipt_no, ', ' order by p.id) from fees.fee_payment p where p.id = any (u.ids)) end,
                                 u.note), 300), ''),
           u.created_at
      from _ru u;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'payment', x, u.new_id from _ru u cross join unnest(u.ids) x
    union all
    select v_org, p_school, 'receipt_group', u.group_id, u.new_id from _ru u where u.group_id is not null;
    -- cheques and DDs keep their state; a cancelled one is bounced in Finance (as Finance's own cancel does)
    insert into fin.fee_cheque (org_id, receipt_id, cheque_no, status, cleared_on, bounced_on, bounce_reason, created_at)
    select v_org, u.new_id, left(coalesce(nullif(btrim(u.reference), ''), u.number), 30),
           case when u.status in ('bounced', 'cancelled') then 'bounced' when u.cheque_status = 'cleared' then 'cleared' else 'received' end,
           case when u.status = 'valid' and u.cheque_status = 'cleared' then coalesce(u.cleared_on, u.paid_on) end,
           case when u.status in ('bounced', 'cancelled') then coalesce(u.rev_on, u.paid_on) end,
           case when u.status = 'cancelled' then 'Receipt cancelled' when u.status = 'bounced' then left(coalesce(nullif(btrim(u.rev_reason), ''), 'Bounced'), 200) end,
           u.created_at
      from _ru u where u.mode in ('cheque', 'dd');
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'cheque', u.first_id, c.id from fin.fee_cheque c join _ru u on u.new_id = c.receipt_id;
    insert into fin.fee_adjustment (org_id, kind, payer_id, receipt_id, amount, reason, created_at)
    select v_org, 'receipt_cancel', u.payer_id, u.new_id, u.amount, fin._fee_ct_reason(u.rev_reason, 'Cancelled in CampusTwin'),
           coalesce((coalesce(u.rev_on, u.paid_on) + time '12:00') at time zone 'Asia/Kolkata', u.created_at)
      from _ru u where u.status = 'cancelled';

    -- refunds: refund rows, the money taken from the student's receipts as refunded advance
    delete from _rf where true;
    insert into _rf
    select p.id, p.student_id, pm.payer_id, p.invoice_id, p.amount, p.paid_on, p.receipt_no, coalesce(p.note, p.payee), p.created_at, nextval(sq_a), null
      from fees.fee_payment p join _pm pm on pm.student_id = p.student_id
     where p.school_id = p_school and p.student_id = any (v_ids) and p.kind = 'refund'
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'refund' and m.ct_id = p.id);
    if v_state = 'L' then
      update _rf f set voucher_id = (
        select l.voucher_id from core.link_fin_voucher l join fin.voucher vv on vv.id = l.voucher_id and vv.org_id = v_org and vv.status = 'posted'
         where l.org_id = v_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_payment' and l.source_id = f.ct_id::text and l.part = 'refund'
         order by l.id limit 1);
    end if;
    insert into fin.fee_adjustment (id, org_id, kind, payer_id, demand_id, amount, reason, voucher_id, created_at)
    overriding system value
    select f.new_id, v_org, 'refund', f.payer_id, d.id, f.amount,
           fin._fee_ct_reason('Refund ' || f.receipt_no || coalesce(': ' || nullif(btrim(f.note), ''), ''), 'Refund'), f.voucher_id,
           (f.paid_on + time '12:00') at time zone 'Asia/Kolkata'
      from _rf f left join fin.fee_demand d on d.org_id = v_org and d.ct_bill_id = f.invoice_id;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) select v_org, p_school, 'refund', f.ct_id, f.new_id from _rf f;

    -- money on bills, state-based (D5): each bill paid as in CampusTwin, receipts allocated in date order, the rest is advance
    delete from _lq where true;
    insert into _lq
    with tgt as (
      select b.new_id demand_id, case when b.status = 'cancelled' then 0 else least(greatest(b.paid_amount, 0), d.net) end t
        from _bi b join fin.fee_demand d on d.id = b.new_id),
    lt as (
      select l.id line_id, l.payer_id, l.demand_id, l.due_date, l.gross - l.concession - l.waived cap, tgt.t,
             sum(l.gross - l.concession - l.waived) over (partition by l.demand_id order by l.id) cum
        from fin.fee_demand_line l join tgt on tgt.demand_id = l.demand_id),
    lp as (select lt.*, least(lt.cap, greatest(0, lt.t - (lt.cum - lt.cap))) want from lt)
    select lp.line_id, lp.payer_id, lp.want, sum(lp.want) over (partition by lp.payer_id order by lp.due_date, lp.demand_id, lp.line_id)
      from lp where lp.want > 0;
    delete from _rc where true;
    insert into _rc
    with rf as (select f.payer_id, sum(f.amount) r from _rf f group by f.payer_id),
    ru as (select u.new_id receipt_id, u.payer_id, u.amount, u.paid_on,
                  sum(u.amount) over (partition by u.payer_id order by u.paid_on desc, u.new_id desc) cumd
             from _ru u where u.status = 'valid'),
    rr as (select ru.*, least(ru.amount, greatest(0, coalesce(rf.r, 0) - (ru.cumd - ru.amount))) advref from ru left join rf on rf.payer_id = ru.payer_id)
    select rr.receipt_id, rr.payer_id, rr.advref, rr.amount - rr.advref,
           sum(rr.amount - rr.advref) over (partition by rr.payer_id order by rr.paid_on, rr.receipt_id)
      from rr;
    insert into fin.fee_receipt_alloc (org_id, receipt_id, line_id, amount)
    select v_org, rc.receipt_id, q.line_id, least(q.lend, rc.rend) - greatest(q.lend - q.want, rc.rend - rc.c)
      from _lq q join _rc rc on rc.payer_id = q.payer_id
     where rc.rend - rc.c < q.lend and q.lend - q.want < rc.rend and least(q.lend, rc.rend) - greatest(q.lend - q.want, rc.rend - rc.c) > 0;
    update fin.fee_demand_line l set paid = a.s
      from (select a.line_id, sum(a.amount) s from fin.fee_receipt_alloc a where a.receipt_id in (select rc.receipt_id from _rc rc) group by a.line_id) a
     where l.id = a.line_id;
    update fin.fee_receipt fr set allocated = coalesce(a.s, 0), adv_refunded = rc.advref
      from _rc rc left join (select a.receipt_id, sum(a.amount) s from fin.fee_receipt_alloc a where a.receipt_id in (select x.receipt_id from _rc x) group by a.receipt_id) a
        on a.receipt_id = rc.receipt_id
     where fr.id = rc.receipt_id;
    update fin.fee_demand d set paid = coalesce(x.p, 0),
           status = case when b.status = 'cancelled' then 'cancelled' when b.status = 'paid' and d.gross - d.concession - d.waived - coalesce(x.p, 0) <= 0 then 'paid'
                         else 'open' end
      from _bi b left join (select l.demand_id, sum(l.paid) p from fin.fee_demand_line l where l.demand_id in (select y.new_id from _bi y) group by l.demand_id) x
        on x.demand_id = b.new_id
     where d.id = b.new_id;

    -- each student's concessions: the latest of each type (approved, or ended); pending ones were drained before the freeze
    insert into fin.payer_concession (org_id, payer_id, rule_id, status, maker_id, note, is_auto, created_at)
    select distinct on (pm.payer_id, m.fin_id) v_org, pm.payer_id, m.fin_id, case when sc.status = 'active' then 'approved' else 'ended' end, null,
           left(sc.note, 300), sc.is_auto, sc.created_at
      from fees.student_concession sc
      join _pm pm on pm.student_id = sc.student_id
      join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'concession_type' and m.ct_id = sc.concession_type_id
      join public.academic_year y on y.id = sc.academic_year_id
     where sc.school_id = p_school and sc.student_id = any (v_ids) and sc.status in ('active', 'removed', 'rejected')
     order by pm.payer_id, m.fin_id, y.start_date desc, sc.id desc
    on conflict (payer_id, rule_id) do nothing;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'student_concession', sc.id, pc.id
      from fees.student_concession sc
      join _pm pm on pm.student_id = sc.student_id
      join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'concession_type' and m.ct_id = sc.concession_type_id
      join fin.payer_concession pc on pc.payer_id = pm.payer_id and pc.rule_id = m.fin_id
     where sc.school_id = p_school and sc.student_id = any (v_ids) and sc.status in ('active', 'removed', 'rejected')
    on conflict do nothing;

    -- fee letters (content kept as issued)
    delete from _lt where true;
    insert into _lt select l.id, nextval(sq_t) from fees.fee_letter_request l
     where l.school_id = p_school and l.student_id = any (v_ids)
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'letter' and m.ct_id = l.id);
    insert into fin.fee_letter_request (id, org_id, payer_id, campus_school_id, campus_student_id, academic_year_id, purpose, addressed_to, note, by_family, requested_by,
                                        requested_name, status, office_note, letter_no, content, decided_by, decided_at, created_at)
    overriding system value
    select t.new_id, v_org, pm.payer_id, p_school, l.student_id, l.academic_year_id, l.purpose, l.addressed_to, l.note,
           exists (select 1 from public.profile pr where pr.id = l.requested_by and pr.role in ('guardian', 'student')), l.requested_by, left(l.requested_name, 160),
           l.status, l.office_note, case when l.status = 'issued' then coalesce(l.letter_no, 'CT-' || l.id) else l.letter_no end,
           case when l.status = 'issued' then coalesce(l.content, '{}'::jsonb) else l.content end, fin._fee_ct_user(l.decided_by), l.decided_at, l.created_at
      from _lt t join fees.fee_letter_request l on l.id = t.ct_id join _pm pm on pm.student_id = l.student_id
    on conflict do nothing;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'letter', t.ct_id, t.new_id from _lt t where exists (select 1 from fin.fee_letter_request x where x.id = t.new_id);

    -- online orders of these students (same public ids) and their events
    delete from _po where true;
    insert into _po select o.id, nextval(sq_o) from fees.payment_order o
     where o.school_id = p_school and o.student_id = any (v_ids) and o.invoice_id is not null
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'pay_order' and m.ct_id = o.id)
       and not exists (select 1 from fin.fee_pay_order x where x.public_id = o.public_id);
    insert into fin.fee_pay_order (id, org_id, public_id, kind, gateway_id, provider, mode, payer_id, demand_ids, campus_school_id, enquiry_id, created_by,
                                   payer_name, payer_email, payer_phone, amount, currency, provider_order_id, provider_payment_id, status, failure_reason,
                                   received_amount, credited_amount, refund_due, refunded_amount, method, gateway_fee, settlement_ref, settled_on, receipt_id,
                                   created_at, expires_at, paid_at)
    overriding system value
    select t.new_id, v_org, o.public_id, 'fees', gm.fin_id, o.provider, o.mode, pm.payer_id, array[d.id], p_school, o.enquiry_id, o.created_by,
           left(o.payer_name, 120), left(o.payer_email, 200), left(o.payer_phone, 20), o.amount, 'INR', left(o.provider_order_id, 120), left(o.provider_payment_id, 120),
           o.status, left(o.failure_reason, 200), o.received_amount, o.credited_amount, greatest(coalesce(o.refund_due, 0), 0), greatest(coalesce(o.refunded_amount, 0), 0),
           left(o.method, 40), o.gateway_fee, left(o.settlement_ref, 80), o.settled_on, rm.fin_id, o.created_at, o.expires_at, o.paid_at
      from _po t join fees.payment_order o on o.id = t.ct_id
      join _pm pm on pm.student_id = o.student_id
      join fin.fee_ct_map gm on gm.org_id = v_org and gm.kind = 'gateway' and gm.ct_id = o.gateway_id
      join fin.fee_demand d on d.org_id = v_org and d.ct_bill_id = o.invoice_id
      left join fin.fee_ct_map rm on rm.org_id = v_org and rm.kind = 'payment' and rm.ct_id = o.fee_payment_id;
    insert into fin.fee_pay_event (org_id, order_id, kind, detail, at)
    select v_org, t.new_id, left(coalesce(nullif(e.kind, ''), 'event'), 40), coalesce(e.detail, '{}'::jsonb), e.at
      from _po t join fees.payment_event e on e.order_id = t.ct_id
     where exists (select 1 from fin.fee_pay_order x where x.id = t.new_id);
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'pay_order', t.ct_id, t.new_id from _po t where exists (select 1 from fin.fee_pay_order x where x.id = t.new_id);

    -- sponsor shares: scholarship sponsor disbursements (0863)
    for r in select sp.*, pm.payer_id, d.id demand_id, coalesce(fin.fee_year_label(y.name, y.start_date), fin.fy(i.due_date)) fy, pa.name pname, pa.admission_no, pa.class_key
               from fees.invoice_sponsor sp
               join fees.fee_invoice i on i.id = sp.invoice_id
               join _pm pm on pm.student_id = sp.student_id
               join fin.payer pa on pa.id = pm.payer_id
               join fin.fee_demand d on d.org_id = v_org and d.ct_bill_id = sp.invoice_id
               left join public.academic_year y on y.id = i.academic_year_id
              where sp.school_id = p_school and sp.student_id = any (v_ids)
                and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'sponsor_share' and m.ct_id = sp.id)
              order by sp.id loop
      select x.id into v from fin.scholarship_sponsor x where x.org_id = v_org and lower(btrim(x.name)) = lower(btrim(r.sponsor));
      if v is null then
        insert into fin.scholarship_sponsor (org_id, name, kind, note) values (v_org, left(btrim(r.sponsor), 120), 'private', 'From CampusTwin sponsor shares') returning id into v;
      end if;
      v_name := left(btrim(r.sponsor), 100) || ' sponsorship';
      select x.id into v2 from fin.scholarship_scheme x where x.org_id = v_org and lower(btrim(x.name)) = lower(v_name) and coalesce(x.fy, '') = coalesce(r.fy, '');
      if v2 is null then
        insert into fin.scholarship_scheme (org_id, name, kind, sponsor_id, fy, amount_kind, amount, status)
        values (v_org, v_name, 'sponsor', v, r.fy, 'amount', r.amount, 'open') returning id into v2;
      end if;
      select x.id into v_par from fin.scholarship_application x where x.scheme_id = v2 and x.payer_id = r.payer_id;
      if v_par is null then
        insert into fin.scholarship_application (org_id, scheme_id, payer_id, applicant_name, admission_no, class_key, status, awarded, docs_verified, decided_at, reason)
        values (v_org, v2, r.payer_id, left(r.pname, 160), r.admission_no, r.class_key, 'approved', case when r.status <> 'rejected' then r.amount end, true, r.created_at,
                'Sponsor share brought in from CampusTwin')
        returning id into v_par;
      elsif r.status <> 'rejected' then
        update fin.scholarship_application set awarded = coalesce(awarded, 0) + r.amount where id = v_par;
      end if;
      insert into fin.scholarship_disbursement (org_id, application_id, scheme_id, amount, mode, demand_id, sponsor_status, claim_ref, note, sponsor_updated_at,
                                                paid_on, created_at)
      values (v_org, v_par, v2, r.amount, 'sponsor', r.demand_id, r.status, r.claim_ref, left(concat_ws('. ', r.scheme, r.note), 300), r.updated_at,
              case when r.status = 'received' then (r.updated_at at time zone 'Asia/Kolkata')::date end, r.created_at)
      returning id into v;
      insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'sponsor_share', r.id, v);
    end loop;

    -- these students are done
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'student', x, coalesce((select pm.payer_id from _pm pm where pm.student_id = x), 0) from unnest(v_ids) x
    on conflict do nothing;
    v_out := v_out || jsonb_build_object('students', cardinality(v_ids), 'bills', (select count(*) from _bi), 'receipts', (select count(*) from _ru),
                                         'refunds', (select count(*) from _rf));
  end if;

  -- ------------------------------------------------ when every student is done: the school's closing work
  select count(*) into v_left from public.student s
   where s.school_id = p_school
     and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'student' and m.ct_id = s.id)
     and (app.student_on_roll(s.status)
          or exists (select 1 from fees.fee_invoice i where i.student_id = s.id and i.school_id = p_school)
          or exists (select 1 from fees.student_concession c where c.student_id = s.id and c.school_id = p_school)
          or exists (select 1 from fees.fee_letter_request l where l.student_id = s.id and l.school_id = p_school));
  if v_left = 0 and (select x.finished_at from fin.fee_ct_run x where x.school_id = p_school) is null then
    -- admission application fees paid online (D12): the order, and for a paid one Finance's applicant receipt
    delete from _po where true;
    insert into _po select o.id, nextval(sq_o) from fees.payment_order o
     where o.school_id = p_school and o.invoice_id is null and o.enquiry_id is not null
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'pay_order' and m.ct_id = o.id)
       and not exists (select 1 from fin.fee_pay_order x where x.public_id = o.public_id);
    insert into fin.fee_pay_order (id, org_id, public_id, kind, gateway_id, provider, mode, campus_school_id, enquiry_id, applicant_name, created_by,
                                   payer_name, payer_email, payer_phone, amount, currency, provider_order_id, provider_payment_id, status, failure_reason,
                                   received_amount, credited_amount, refund_due, refunded_amount, method, gateway_fee, settlement_ref, settled_on,
                                   created_at, expires_at, paid_at)
    overriding system value
    select t.new_id, v_org, o.public_id, 'application', gm.fin_id, o.provider, o.mode, p_school, o.enquiry_id, left(ae.child_name, 120), o.created_by,
           left(o.payer_name, 120), left(o.payer_email, 200), left(o.payer_phone, 20), o.amount, 'INR', left(o.provider_order_id, 120), left(o.provider_payment_id, 120),
           o.status, left(o.failure_reason, 200), o.received_amount, o.credited_amount, greatest(coalesce(o.refund_due, 0), 0), greatest(coalesce(o.refunded_amount, 0), 0),
           left(o.method, 40), o.gateway_fee, left(o.settlement_ref, 80), o.settled_on, o.created_at, o.expires_at, o.paid_at
      from _po t join fees.payment_order o on o.id = t.ct_id
      join fin.fee_ct_map gm on gm.org_id = v_org and gm.kind = 'gateway' and gm.ct_id = o.gateway_id
      left join public.admission_enquiry ae on ae.id = o.enquiry_id;
    insert into fin.fee_pay_event (org_id, order_id, kind, detail, at)
    select v_org, t.new_id, left(coalesce(nullif(e.kind, ''), 'event'), 40), coalesce(e.detail, '{}'::jsonb), e.at
      from _po t join fees.payment_event e on e.order_id = t.ct_id
     where exists (select 1 from fin.fee_pay_order x where x.id = t.new_id);
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'pay_order', t.ct_id, t.new_id from _po t where exists (select 1 from fin.fee_pay_order x where x.id = t.new_id);
    with ar as (
      insert into fin.fee_applicant_receipt (org_id, order_id, campus_school_id, enquiry_id, applicant_name, number, receipt_date, amount, reference, is_test, status, created_at)
      select v_org, o.id, p_school, o.enquiry_id, o.applicant_name, upper(o.public_id), (coalesce(o.paid_at, o.created_at) at time zone 'Asia/Kolkata')::date,
             coalesce(nullif(o.credited_amount, 0), o.amount), left(case when o.mode = 'test' then 'TEST ' else '' end || o.provider || ' ' || coalesce(o.provider_payment_id, ''), 80),
             o.mode = 'test', case when o.refunded_amount >= o.amount then 'refunded' else 'posted' end, coalesce(o.paid_at, o.created_at)
        from fin.fee_pay_order o join _po t on t.new_id = o.id
       where o.status = 'paid'
      on conflict do nothing
      returning id, order_id)
    update fin.fee_pay_order o set applicant_receipt_id = ar.id from ar where o.id = ar.order_id;

    -- counter day closes (by the cashier's login)
    insert into fin.fee_day_close (org_id, cashier_id, day, system_cash, system_other, receipts, counted_cash, note, status, closed_at, reopened_by, reopen_reason)
    select v_org, fin._fee_ct_user(c.staff_id), c.day, c.system_cash, c.system_other, c.receipts, c.counted_cash, left(c.note, 300), c.status, c.closed_at,
           fin._fee_ct_user(c.reopened_by), c.reopen_reason
      from fees.cash_day c
     where c.school_id = p_school and fin._fee_ct_user(c.staff_id) is not null
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'cash_day' and m.ct_id = c.id)
    on conflict (org_id, cashier_id, day) do nothing;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'cash_day', c.id, dc.id from fees.cash_day c
      join fin.fee_day_close dc on dc.org_id = v_org and dc.cashier_id = fin._fee_ct_user(c.staff_id) and dc.day = c.day
     where c.school_id = p_school
    on conflict do nothing;

    -- scholarships of the campus: the payer on each application, the demand on each fee credit (plan 2g)
    update fin.scholarship_application a set payer_id = m.fin_id
      from fin.fee_ct_map m
     where a.org_id = v_org and a.campus_school_id = p_school and a.payer_id is null and a.campus_student_id is not null
       and m.org_id = v_org and m.kind = 'payer' and m.ct_id = a.campus_student_id
       and not exists (select 1 from fin.scholarship_application x where x.scheme_id = a.scheme_id and x.payer_id = m.fin_id);
    update fin.scholarship_disbursement x set demand_id = d.id
      from fin.fee_demand d, fees.fee_invoice i
     where x.org_id = v_org and x.campus_invoice_id is not null and x.demand_id is null and i.id = x.campus_invoice_id and i.school_id = p_school
       and d.org_id = v_org and d.ct_bill_id = x.campus_invoice_id;

    -- the receipt series continues CampusTwin's numbers (per campus when the books serve several)
    v_scope := case when v_multi then 'school:' || p_school else '' end;
    insert into fin.fee_receipt_series (org_id, scope, prefix, period, width)
    values (v_org, v_scope, 'R-', case when (fees.settings_of(p_school)).receipt_series = 'calendar' then 'calendar' else 'fy' end, 6)
    on conflict (org_id, scope) do nothing;
    insert into fin.fee_receipt_counter (org_id, scope, period_key, last_no)
    select v_org, v_scope, z.m[1], max(z.m[2]::bigint)
      from (select regexp_match(p.receipt_no, '^R-([0-9]{4}(?:-[0-9]{2})?)-([0-9]{1,9})$') m from fees.fee_payment p where p.school_id = p_school and not coalesce(p.is_refund, false)) z
     where z.m is not null
     group by z.m[1]
    on conflict (org_id, scope, period_key) do update set last_no = greatest(fin.fee_receipt_counter.last_no, excluded.last_no);

    -- the gateway application (CampusTwin's payment profile, when these books have none)
    insert into fin.gateway_profile (org_id, legal_name, entity_type, registration_no, gstin, contact_name, contact_phone, contact_email, address,
                                     admission_refundable, refund_days, hostel_rule, transport_rule, extra_terms, grievance_name, updated_at)
    select v_org, pp.legal_name, pp.entity_type, pp.registration_no, pp.gstin, pp.contact_name, pp.contact_phone, pp.contact_email, pp.address,
           pp.admission_refundable, pp.refund_days, pp.hostel_rule, pp.transport_rule, pp.extra_terms, pp.grievance_name, pp.updated_at
      from fees.payment_profile pp where pp.school_id = p_school
    on conflict (org_id) do nothing;

    -- books kept by the nightly sync (N): one opening receivable journal (D3) for what the payers of this campus owe less their advance
    if v_state = 'N' and (select x.opening_vouchers from fin.fee_ct_run x where x.school_id = p_school) is null then
      select s.receivable_account into v_recv from fin.settings s where s.org_id = v_org;
      select a.id into v_par from fin.account a where a.org_id = v_org and a.code = '3000';
      insert into fin.account (org_id, code, name, root_type, parent_id) values (v_org, '3300', 'Fees receivable brought forward', 'equity', v_par)
      on conflict (org_id, code) do nothing;
      select a.id into v_bf from fin.account a where a.org_id = v_org and a.code = '3300';
        delete from _ob where true;
      insert into _ob
      select x.party_id, x.amt, ((row_number() over (order by x.party_id)) - 1)::int / 2000
        from (select p.party_id, coalesce(d.v, 0) - coalesce(a.v, 0) amt
                from fin.payer p
                left join (select l.payer_id, sum(l.balance) v from fin.fee_demand_line l join fin.fee_demand dd on dd.id = l.demand_id
                            where l.org_id = v_org and dd.status = 'open'
                              and exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'invoice' and m.fin_id = dd.id and m.school_id = p_school)
                            group by l.payer_id) d on d.payer_id = p.id
                left join (select rr.payer_id, sum(rr.advance) v from fin.fee_receipt rr
                            where rr.org_id = v_org and rr.status = 'posted'
                              and exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'payment' and m.fin_id = rr.id and m.school_id = p_school)
                            group by rr.payer_id) a on a.payer_id = p.id
               where p.org_id = v_org and p.campus_school_id = p_school) x
       where x.amt <> 0;
      select coalesce(max(chunk), -1) into v_last from _ob;
      for v_chunk in 0 .. v_last loop
        select coalesce(jsonb_agg(jsonb_build_object('account_id', v_recv, 'party_id', f.party_id, 'debit', case when f.amt > 0 then f.amt end,
                                                     'credit', case when f.amt < 0 then -f.amt end, 'memo', 'Brought forward from CampusTwin') order by f.party_id), '[]'::jsonb),
               coalesce(sum(f.amt), 0)
          into v_lines, v_side from _ob f where f.chunk = v_chunk;
        if v_side <> 0 then
          v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_bf, 'debit', case when v_side < 0 then -v_side end,
                                                                     'credit', case when v_side > 0 then v_side end, 'memo', 'Fees receivable brought forward'));
        end if;
        v := fin._fee_journal(v_org, fin.today(), left('Fee balances brought forward from CampusTwin, ' || coalesce(v_campus, 'campus')
                              || case when v_last > 0 then ' (part ' || (v_chunk + 1) || ' of ' || (v_last + 1) || ')' else '' end, 500), v_lines);
        v_vouchers := v_vouchers || v;
      end loop;
      if cardinality(v_vouchers) > 0 then
        update fin.fee_demand d set voucher_id = v_vouchers[1]
         where d.org_id = v_org and d.voucher_id is null and d.status <> 'cancelled'
           and exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'invoice' and m.fin_id = d.id and m.school_id = p_school);
      end if;
      update fin.fee_ct_run set opening_vouchers = v_vouchers where school_id = p_school;
    end if;

    update fin.fee_ct_run set finished_at = now(),
           result = jsonb_build_object('payers', (select count(*) from fin.fee_ct_map m where m.school_id = p_school and m.kind = 'payer'),
                                       'bills', (select count(*) from fin.fee_ct_map m where m.school_id = p_school and m.kind = 'invoice'),
                                       'receipts', (select count(distinct m.fin_id) from fin.fee_ct_map m where m.school_id = p_school and m.kind = 'payment'),
                                       'opening_vouchers', to_jsonb(v_vouchers))
     where school_id = p_school;
  end if;

  perform set_config('fin.quiet', '', true);
  perform set_config('fin.ct_import', '', true);
  perform fees._as_before(v_ctx);
  return v_out || jsonb_build_object('school', p_school, 'org', v_org, 'books', v_state, 'students_left', v_left, 'more', v_left > 0,
                                     'finished', (select x.finished_at is not null from fin.fee_ct_run x where x.school_id = p_school));
end $function$;
