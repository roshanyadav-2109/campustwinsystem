-- =============================================================================
-- 1006 Whole rupees on quotes and invoices (tester issue 3, 13 Dec 2026: "Rs 631.47 per student and GST Rs 6,90,987.6
-- should round to whole rupees").
--   sales.calc            the base price and the price per student are whole rupees; each campus line is students x that
--                         price; the set-up fee, subtotal and GST are whole rupees; the total is taxable + GST (it adds up).
--   billing._make_invoice the invoice lines are whole rupees (also for quotes saved before this, with paise).
--   billing._split        GST is rounded to whole rupees; CGST is half of it rounded and SGST the rest (CGST + SGST = GST).
-- Quotes already saved keep their stored figures; a revision recomputes them. Self-test: scripts/test-1006.sql. Idempotent.
-- =============================================================================
begin;

create or replace function sales.calc(p_card jsonb, p_in jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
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
    lines := '[]'::jsonb; tot_stu := 0;
    for c in select e from jsonb_array_elements(p_in->'campuses') e loop
      stu := round(coalesce((c->>'students')::numeric, 0) * power(1 + coalesce((c->>'growth_pct')::numeric, 0) / 100, y - 1));
      tot_stu := tot_stu + stu;
    end loop;
    if tot_stu <= 0 then raise exception 'Enter the number of students.'; end if;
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
      amt := round(stu * pps);
      yr_amt := yr_amt + amt;
      lines := lines || jsonb_build_object('campus', coalesce(nullif(btrim(c->>'name'), ''), 'Campus'), 'students', stu, 'amount', amt);
    end loop;
    if y = 1 then v_students_y1 := tot_stu; end if;
    v_sub := v_sub + yr_amt; v_cost_total := v_cost_total + tot_stu * v_cost;
    years := years || jsonb_build_object('year', y, 'students', tot_stu, 'price_per_student', pps, 'volume_pct', v_vol, 'commit_pct', v_commit,
      'surcharge_pct', v_sur, 'discount_pct', v_disc, 'amount', yr_amt, 'lines', lines);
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
    'type', v_type, 'tier', v_tier, 'avg_fee', v_fee, 'base_price', v_base, 'years', v_years, 'payment_plan', v_plan, 'discount_pct', v_disc,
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
end $$;

create or replace function billing._split(p_inv bigint) returns void language plpgsql security definer set search_path = '' as $$
declare i billing.invoice; v_ours text; v_theirs text; v_tax numeric;
begin
  select * into i from billing.invoice where id = p_inv;
  v_ours := billing._state_code(i.company->>'state_code');
  v_theirs := billing._state_code(coalesce(i.buyer->>'state_code', ''));
  v_tax := round(i.taxable * i.gst_pct / 100);
  update billing.invoice set gst = v_tax, total = i.taxable + v_tax,
    intra = case when v_ours is null or v_theirs is null then null else v_ours = v_theirs end,
    cgst = case when v_ours is not null and v_ours = v_theirs then round(v_tax / 2) else 0 end,
    sgst = case when v_ours is not null and v_ours = v_theirs then v_tax - round(v_tax / 2) else 0 end,
    igst = case when v_ours is not null and v_theirs is not null and v_ours <> v_theirs then v_tax else 0 end,
    place_of_supply = (select s.name || ' (' || s.code || ')' from billing.gst_state s where s.code = v_theirs)
   where id = p_inv;
end $$;

create or replace function billing._make_invoice(p_customer bigint, p_by text) returns bigint
language plpgsql security definer set search_path = '' as $$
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
      'detail', (r#>>'{yearly,0,students}') || ' students at ' || (r#>>'{yearly,0,price_per_student}') || ' per student per year', 'amount', v_sub));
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
end $$;

commit;
