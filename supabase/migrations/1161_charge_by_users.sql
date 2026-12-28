-- =============================================================================
-- 1161 Charge by users (owner, 28 Dec 2026): a student with their parents is 1 user, each teacher or staff member with a
-- sign-in is 1 user, all at the same rate.
--
-- A quote made with count_by = 'users' says so in its result (unit = 'user'); its yearly "students" is then everyone who is
-- billed (student_users + staff_users), so the schedule, the volume bands and the true-up work on it as they are.
-- Quotes and contracts made before this stay on students: nobody signed on students is ever counted for staff.
-- The set-up fee still goes by students. Staff numbers do not grow with the students' yearly growth.
-- =============================================================================

CREATE OR REPLACE FUNCTION sales.calc(p_card jsonb, p_in jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_type text := coalesce(p_in->>'type', 'college');
  v_fee numeric := coalesce((p_in->>'avg_fee')::numeric, 0);
  v_years int := least(3, greatest(1, coalesce((p_in->>'years')::int, 1)));
  v_plan text := coalesce(nullif(p_in->>'payment_plan', ''), 'yearly');
  v_disc numeric := least(100, greatest(0, coalesce((p_in->>'discount_pct')::numeric, 0)));
  v_lock boolean := coalesce((p_in->>'lock_price')::boolean, false);
  v_course int := least(8, greatest(1, coalesce((p_in->>'course_years')::int, 4)));
  v_erp numeric := nullif(p_in->>'current_erp_spend', '')::numeric;
  v_setup boolean := coalesce((p_in->>'include_setup')::boolean, true);
  v_base numeric; v_tier text; v_tier_mult numeric := 1; t jsonb;
  v_inc numeric := coalesce((p_card->>'yearly_increase_pct')::numeric, 0);
  v_sur numeric; v_commit numeric; v_gst numeric := coalesce((p_card->>'gst_pct')::numeric, 18);
  v_cost numeric := coalesce((p_card->>'cost_per_student_year')::numeric, 0);
  y int; c jsonb; stu numeric; tot_stu numeric; v_vol numeric; pps numeric; amt numeric; yr_amt numeric;
  years jsonb := '[]'::jsonb; lines jsonb; v_sub numeric := 0; v_setup_fee numeric := 0; v_students_y1 numeric := 0;
  v_cost_total numeric := 0; v_warn jsonb := '[]'::jsonb; b jsonb; first_pps numeric := null;
  v_ncamp int := coalesce(jsonb_array_length(p_in->'campuses'), 0);
  v_users boolean := coalesce(p_in->>'count_by', '') = 'users'; stf numeric; tot_stf numeric;
begin
  if v_type not in ('school', 'college', 'university') then raise exception 'Unknown institution type.'; end if;
  if v_ncamp = 0 then raise exception 'Add at least one campus with students.'; end if;
  if v_plan not in ('yearly', 'quarterly', 'monthly', 'batch') then raise exception 'Unknown payment plan.'; end if;
  if v_fee <= 0 then raise exception 'The average yearly fee is needed.'; end if;

  if v_type = 'school' then
    v_base := (p_card#>>'{school,base_month}')::numeric * 12;
    -- tiers sorted by their upper fee limit; the last has no limit
    for t in select e from jsonb_array_elements(p_card#>'{school,tiers}') e order by coalesce((e->>'max_fee')::numeric, 1e18) loop
      if t->>'max_fee' is null or v_fee <= (t->>'max_fee')::numeric then v_tier := t->>'name'; v_tier_mult := (t->>'mult')::numeric; exit; end if;
    end loop;
    v_base := round(v_base * v_tier_mult);
  else
    v_base := round(least((p_card#>>'{college,max}')::numeric, greatest((p_card#>>'{college,min}')::numeric, v_fee * (p_card#>>'{college,pct}')::numeric / 100)));
  end if;
  v_sur := coalesce((p_card#>>array['payment', v_plan])::numeric, 0);
  v_commit := coalesce((p_card#>>array['commitment', v_years::text])::numeric, 0);

  for y in 1..v_years loop
    lines := '[]'::jsonb; tot_stu := 0; tot_stf := 0;
    for c in select e from jsonb_array_elements(p_in->'campuses') e loop
      stu := round(coalesce((c->>'students')::numeric, 0) * power(1 + coalesce((c->>'growth_pct')::numeric, 0) / 100, y - 1));
      tot_stu := tot_stu + stu;
      if v_users then tot_stf := tot_stf + greatest(0, round(coalesce((c->>'staff')::numeric, 0))); end if;
    end loop;
    if tot_stu <= 0 then raise exception 'Enter the number of students.'; end if;
    if y = 1 then v_students_y1 := tot_stu; end if;   -- the set-up fee goes by students
    tot_stu := tot_stu + tot_stf;                     -- from here on: everyone who is billed
    v_vol := 0;
    select (e->>'pct')::numeric into v_vol from jsonb_array_elements(p_card->'volume_bands') e
     where (e->>'from')::numeric <= tot_stu order by (e->>'from')::numeric desc limit 1;
    v_vol := coalesce(v_vol, 0);
    pps := v_base * (1 - v_vol / 100) * (1 - v_commit / 100);
    if not v_lock and v_inc <> 0 then pps := pps * power(1 + v_inc / 100, y - 1); end if;
    pps := round(pps * (1 + v_sur / 100) * (1 - v_disc / 100));
    first_pps := coalesce(first_pps, pps);
    yr_amt := 0;
    for c in select e from jsonb_array_elements(p_in->'campuses') e loop
      stu := round(coalesce((c->>'students')::numeric, 0) * power(1 + coalesce((c->>'growth_pct')::numeric, 0) / 100, y - 1));
      stf := case when v_users then greatest(0, round(coalesce((c->>'staff')::numeric, 0))) else 0 end;
      amt := round((stu + stf) * pps);
      yr_amt := yr_amt + amt;
      lines := lines || (jsonb_build_object('campus', coalesce(nullif(btrim(c->>'name'), ''), 'Campus'), 'students', stu + stf, 'amount', amt)
        || case when v_users then jsonb_build_object('student_users', stu, 'staff_users', stf) else '{}'::jsonb end);
    end loop;
    v_sub := v_sub + yr_amt; v_cost_total := v_cost_total + tot_stu * v_cost;
    years := years || (jsonb_build_object('year', y, 'students', tot_stu, 'price_per_student', pps, 'volume_pct', v_vol, 'commit_pct', v_commit,
      'surcharge_pct', v_sur, 'discount_pct', v_disc, 'amount', yr_amt, 'lines', lines)
      || case when v_users then jsonb_build_object('student_users', tot_stu - tot_stf, 'staff_users', tot_stf) else '{}'::jsonb end);
  end loop;

  if v_setup then
    select coalesce((e->>'fee')::numeric, 0) into v_setup_fee
      from jsonb_array_elements(p_card->'setup'->v_type) e
     where e->>'up_to' is null or v_students_y1 <= (e->>'up_to')::numeric
     order by coalesce((e->>'up_to')::numeric, 1e18) limit 1;
    v_setup_fee := round(coalesce(v_setup_fee, 0));
  end if;

  if v_disc > (p_card#>>'{discount_limit,owner}')::numeric then v_warn := v_warn || to_jsonb('Discount is above even the owner limit.'::text); end if;
  return jsonb_build_object(
    'unit', case when v_users then 'user' else 'student' end, 'type', v_type, 'tier', v_tier, 'avg_fee', v_fee, 'base_price', v_base, 'years', v_years, 'payment_plan', v_plan, 'discount_pct', v_disc,
    'yearly', years, 'subtotal', round(v_sub), 'setup_fee', round(v_setup_fee),
    'taxable', round(v_sub + v_setup_fee), 'gst_pct', v_gst, 'gst', round((v_sub + v_setup_fee) * v_gst / 100),
    'total', round(v_sub + v_setup_fee) + round((v_sub + v_setup_fee) * v_gst / 100),
    'per_student_year_one', first_pps,
    'per_student_whole_course', case when v_plan = 'batch' then round(first_pps * v_course) end,
    'course_years', case when v_plan = 'batch' then v_course end,
    'erp', case when v_erp is null then null else jsonb_build_object('yearly', v_erp, 'contract_total', round(v_erp * v_years),
        'saving', round(v_erp * v_years - v_sub), 'saving_pct', case when v_erp > 0 then round((v_erp * v_years - v_sub) / (v_erp * v_years) * 100, 1) end) end,
    'margin', jsonb_build_object('cost_per_student_year', v_cost, 'cost', round(v_cost_total), 'revenue', round(v_sub),
        'margin', round(v_sub - v_cost_total), 'margin_pct', case when v_sub > 0 then round((v_sub - v_cost_total) / v_sub * 100, 1) end),
    'limit_csm', (p_card#>>'{discount_limit,csm}')::numeric, 'limit_owner', (p_card#>>'{discount_limit,owner}')::numeric,
    'warnings', v_warn);
end $function$
;

CREATE OR REPLACE FUNCTION billing._contract(c billing.customer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('unit', coalesce(q.result->>'unit', 'student'), 'years', coalesce((q.result->>'years')::int, 1), 'plan', coalesce(q.result->>'payment_plan', 'yearly'),
    'periods', case when q.result->>'payment_plan' = 'batch' then 1 else billing._periods(q.result->>'payment_plan') end,
    'card', q.rate_card_id, 'start', billing._start(c),
    'renewal_on', (billing._start(c) + make_interval(years => coalesce((q.result->>'years')::int, 1)))::date,
    'yearly', coalesce((select jsonb_agg(jsonb_build_object('year', (y->>'year')::int, 'students', round((y->>'students')::numeric)::int,
                 'pps', (y->>'price_per_student')::numeric, 'volume_pct', coalesce((y->>'volume_pct')::numeric, 0), 'amount', round((y->>'amount')::numeric)) order by (y->>'year')::int)
               from jsonb_array_elements(q.result->'yearly') y), '[]'::jsonb))
    from sales.quote q where q.id = c.quote_id
$function$
;

CREATE OR REPLACE FUNCTION billing._active_students(c billing.customer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with sc as (select s.id, s.name from public.school s where s.id = c.school_id or (c.university_id is not null and s.university_id = c.university_id)),
  -- one person = one user, also when they work at several campuses of the customer; whoever has left is not counted
  st as (select x.school_id, count(*) n from (
           select distinct on (m.user_id) m.user_id, m.school_id
             from public.person_membership m join public.staff f on f.id = m.staff_id
            where m.role = 'staff' and m.school_id in (select id from sc) and (f.left_on is null or f.left_on > current_date)
              and coalesce(billing._contract(c)->>'unit', 'student') = 'user'
            order by m.user_id, m.school_id) x group by x.school_id)
  select coalesce(jsonb_agg(jsonb_build_object('school_id', sc.id, 'name', sc.name,
           'students', (select count(*) from public.student p where p.school_id = sc.id and app.student_on_roll(p.status)),
           'staff', coalesce((select st.n from st where st.school_id = sc.id), 0)) order by sc.name), '[]'::jsonb)
    from sc
$function$
;

CREATE OR REPLACE FUNCTION billing._count(p_customer bigint, p_by text, p_on date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c billing.customer; v_campus jsonb; v_total int; v_y int; v_cid bigint; v_base int; v_allow int; v_earlier int; v_extra int; v_pps numeric;
        v_end date; v_ml int; k jsonb; v_t bigint;
begin
  select * into c from billing.customer where id = p_customer;
  if c.school_id is null and c.university_id is null then return jsonb_build_object('error', 'The account is not live, so there is nothing to count.'); end if;
  v_campus := billing._active_students(c);
  select coalesce(sum((e->>'students')::int + coalesce((e->>'staff')::int, 0)), 0) into v_total from jsonb_array_elements(v_campus) e;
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
end $function$
;

CREATE OR REPLACE FUNCTION billing._make_invoice(p_customer bigint, p_by text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c billing.customer; q sales.quote; r jsonb; v_plan text; v_y1 numeric; v_sub numeric; v_setup numeric; v_lines jsonb; v_taxable numeric;
        v_kind text; v_num text; v_id bigint; v_days int; v_label text;
begin
  select * into c from billing.customer where id = p_customer;
  select * into q from sales.quote where id = c.quote_id;
  r := q.result;
  v_plan := coalesce(r->>'payment_plan', 'yearly');
  v_y1 := round((r#>>'{yearly,0,amount}')::numeric);
  v_sub := case v_plan when 'quarterly' then round(v_y1 / 4) when 'monthly' then round(v_y1 / 12) else v_y1 end;
  v_label := 'CampusTwin subscription, year 1' || case v_plan when 'quarterly' then ', first quarter' when 'monthly' then ', first month' else '' end;
  v_setup := round(coalesce((r->>'setup_fee')::numeric, 0));
  v_lines := jsonb_build_array(jsonb_build_object('description', v_label,
      'detail', (r#>>'{yearly,0,students}') || case when r->>'unit' = 'user'
        then ' users (' || (r#>>'{yearly,0,student_users}') || ' students with their parents, ' || (r#>>'{yearly,0,staff_users}') || ' teachers and staff) at ' || (r#>>'{yearly,0,price_per_student}') || ' per user per year'
        else ' students at ' || (r#>>'{yearly,0,price_per_student}') || ' per student per year' end, 'amount', v_sub));
  if v_setup > 0 then v_lines := v_lines || jsonb_build_object('description', 'One-time set-up and data migration', 'detail', null, 'amount', v_setup); end if;
  v_taxable := v_sub + v_setup;
  v_kind := case when billing._company_ready() and coalesce(c.state_code, left(c.gstin, 2)) is not null then 'tax' else 'proforma' end;
  v_num := billing._next(case when v_kind = 'tax' then 'CT' else 'PI' end, current_date);
  v_days := coalesce((billing._company()->>'payment_days')::int, 15);
  insert into billing.invoice (customer_id, quote_id, kind, number, proforma_number, issue_date, due_date, lines, taxable, gst_pct, gst, total, company, buyer, created_by,
                               finalised_at, finalised_by)
  values (c.id, q.id, v_kind, v_num, case when v_kind = 'proforma' then v_num end, current_date, current_date + v_days, v_lines, v_taxable,
          coalesce((r->>'gst_pct')::numeric, 18), 0, v_taxable, billing._company() || jsonb_build_object('sac', coalesce(billing._company()->>'sac', '998315')),
          billing._buyer(c), lower(p_by), case when v_kind = 'tax' then now() end, case when v_kind = 'tax' then lower(p_by) end)
  returning id into v_id;
  perform billing._split(v_id);
  perform billing._log(p_by, case when v_kind = 'tax' then 'issued tax invoice' else 'issued proforma invoice' end, v_num, jsonb_build_object('customer', c.name, 'quote', q.number || ' v' || q.revision));
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION sales._public_quote(q sales.quote)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('unit', coalesce(q.result->>'unit', 'student'), 'id', q.id, 'number', q.number, 'revision', q.revision, 'status', q.status, 'valid_until', q.valid_until,
    'institution', l.institution, 'type', l.inst_type, 'city', l.city, 'state', l.state, 'products', to_jsonb(l.products),
    'years', (select jsonb_agg(jsonb_build_object('year', y->'year', 'students', y->'students', 'price_per_student', y->'price_per_student', 'amount', y->'amount', 'student_users', y->'student_users', 'staff_users', y->'staff_users',
                'lines', y->'lines') order by (y->>'year')::int) from jsonb_array_elements(q.result->'yearly') y),
    'payment_plan', q.result->'payment_plan', 'subtotal', q.result->'subtotal', 'setup_fee', q.result->'setup_fee', 'taxable', q.result->'taxable',
    'gst_pct', q.result->'gst_pct', 'gst', q.result->'gst', 'total', q.result->'total', 'per_student_year_one', q.result->'per_student_year_one',
    'per_student_whole_course', q.result->'per_student_whole_course', 'course_years', q.result->'course_years', 'discount_pct', q.discount_pct,
    'yearly_total', q.result#>'{yearly,0,amount}',
    'saving', case when coalesce((q.result#>>'{erp,saving}')::numeric, 0) > 0 then q.result#>'{erp,saving}' end,
    'terms', (select value from billing.setting where key = 'quote_terms'),
    'accepted', (select jsonb_build_object('name', r.name, 'designation', r.designation, 'email', r.email, 'at', r.at, 'by_staff', r.by_staff is not null)
                   from sales.quote_response r where r.quote_id = q.id and r.kind = 'accepted' order by r.id desc limit 1))
    from sales.lead l where l.id = q.lead_id
$function$
;

CREATE OR REPLACE FUNCTION core.billing_period_issue(p_email text, p_customer bigint, p_year integer, p_period integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
             'detail', (r->>'students') || ' ' || (k->>'unit') || 's at ' || (r->>'pps') || ' per ' || (k->>'unit') || ' per year' || case when n > 1 then ', 1/' || n || ' of the year' else '' end
                       || case when p_year > 1 then ' (' || (r->>'how') || ')' else '' end, 'amount', (r->>'amount')::numeric)), p_email, 'issued scheduled invoice');
  insert into billing.period_invoice (customer_id, year_no, period_no, invoice_id, students, pps, amount, basis)
  values (c.id, p_year, p_period, v_inv, (r->>'students')::int, (r->>'pps')::numeric, (r->>'amount')::numeric, r);
  return jsonb_build_object('ok', true, 'invoice_id', v_inv, 'number', (select number from billing.invoice where id = v_inv));
end $function$
;

CREATE OR REPLACE FUNCTION core.billing_trueup_issue(p_email text, p_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t billing.trueup; c billing.customer; v_inv bigint; v_days int := coalesce((billing._company()->>'trueup_notice_days')::int, 7); v_unit text;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into t from billing.trueup where id = p_id for update;
  if t.id is null or t.status <> 'told' then return jsonb_build_object('error', 'Tell the customer first; the invoice follows the heads-up.'); end if;
  if t.told_at::date + v_days > current_date then
    return jsonb_build_object('error', 'The customer was told on ' || to_char(t.told_at, 'DD Mon') || '; the invoice can be issued from ' || to_char(t.told_at::date + v_days, 'DD Mon YYYY') || '.'); end if;
  if t.amount <= 0 then return jsonb_build_object('error', 'Nothing to invoice (no months left in the contract year). Waive it.'); end if;
  select * into c from billing.customer where id = t.customer_id;
  v_unit := coalesce(billing._contract(c)->>'unit', 'student');
  v_inv := billing._invoice_for(c, jsonb_build_array(jsonb_build_object('description', 'CampusTwin: extra ' || v_unit || 's, contract year ' || t.contract_year,
             'detail', t.extra || ' ' || v_unit || 's above ' || (t.base + t.allowance + t.earlier) || ' (count of ' || t.counted || ') at ' || t.pps || ' per ' || v_unit || ' per year, '
                       || t.months_left || ' of 12 months', 'amount', t.amount)), p_email, 'issued true-up invoice');
  update billing.trueup set status = 'invoiced', invoice_id = v_inv, decided_by = lower(p_email), decided_at = now() where id = t.id;
  return jsonb_build_object('ok', true, 'invoice_id', v_inv, 'number', (select number from billing.invoice where id = v_inv));
end $function$
;
