-- 0304: two more temp-table DELETEs without WHERE (Supabase pg-safeupdate rejects them from the app): Form 138 data and month challan allocation.

CREATE OR REPLACE FUNCTION hr.form138_data(p_org uuid, p_fy date, p_quarter integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare ss hr.stat_setting; q1 date; q2 date; v_rows jsonb; v_csv text; v_problems text[]; v_annual jsonb := null; v_tot jsonb; kk text;
begin
  if not hr._stat_ok(p_org) then raise exception 'You cannot open statutory files'; end if;
  if p_quarter not between 1 and 4 then raise exception 'Quarter must be 1 to 4'; end if;
  select * into ss from hr.stat_setting where org_id = p_org;
  q1 := (p_fy + make_interval(months => (p_quarter - 1) * 3))::date; q2 := (q1 + interval '3 months')::date;
  kk := hr._org_key(p_org);
  create temp table if not exists _f138 (code text, name text, pan text, month date, gross numeric, taxable numeric, tds numeric, regime text) on commit drop;
  delete from _f138 where true;
  insert into _f138
    select e.code, e.full_name, case when s.pan_enc is null then null else extensions.pgp_sym_decrypt(s.pan_enc, kk) end, l.month, l.gross, l.taxable, l.tds,
           coalesce(d.regime, 'new')
    from hr.stat_ledger l join hr.employee e on e.org_id = l.org_id and e.id = l.employee_id
    left join hr.employee_secret s on s.org_id = l.org_id and s.employee_id = l.employee_id
    left join hr.tax_declaration d on d.org_id = l.org_id and d.employee_id = l.employee_id and d.fy_start = p_fy
    where l.org_id = p_org and l.month >= q1 and l.month < q2 and (l.taxable > 0 or l.tds > 0);
  select coalesce(jsonb_agg(to_jsonb(f) order by f.code, f.month), '[]'::jsonb) into v_rows from _f138 f;
  select 'Quarter,Employee code,PAN,Name,Month,Gross salary,Taxable salary,Tax deducted,Regime'
         || coalesce(E'\n' || string_agg(concat_ws(',', 'Q' || p_quarter, hr._csv(f.code), hr._csv(coalesce(f.pan, '')), hr._csv(f.name),
              to_char(f.month, 'MM/YYYY'), f.gross, f.taxable, f.tds, f.regime), E'\n' order by f.code, f.month), '')
    into v_csv from _f138 f;
  select coalesce(array_agg(distinct f.code || ' ' || f.name order by f.code || ' ' || f.name), '{}') into v_problems from _f138 f where f.pan is null;
  select jsonb_build_object('taxable', coalesce(sum(f.taxable), 0), 'tds', coalesce(sum(f.tds), 0), 'people', count(distinct f.code)) into v_tot from _f138 f;
  if p_quarter = 4 then
    select coalesce(jsonb_agg(jsonb_build_object('code', e.code, 'name', e.full_name, 'summary', hr._annual_summary(p_org, e.id, p_fy)) order by e.code), '[]'::jsonb)
      into v_annual from hr.employee e
     where e.org_id = p_org and exists (select 1 from hr.stat_ledger l where l.org_id = e.org_id and l.employee_id = e.id and l.month >= p_fy and l.month < (p_fy + interval '1 year'));
  end if;
  perform hr.log_export(p_org, 'form138_q' || p_quarter || ' (PAN included)', jsonb_array_length(v_rows));
  return jsonb_build_object('deductor', jsonb_build_object('name', ss.legal_name, 'tan', ss.tan, 'pan', ss.employer_pan, 'address', ss.address,
                              'responsible_person', ss.signatory_name), 'fy_start', p_fy, 'quarter', p_quarter, 'rows', v_rows, 'csv', v_csv,
                            'missing_pan', to_jsonb(v_problems), 'totals', v_tot, 'annual', v_annual,
                            'due_date', case p_quarter when 1 then (p_fy + interval '3 months 30 days')::date when 2 then make_date(extract(year from p_fy)::int, 10, 31)
                                               when 3 then make_date(extract(year from p_fy)::int + 1, 1, 31) else make_date(extract(year from p_fy)::int + 1, 5, 31) end);
end $function$
;

CREATE OR REPLACE FUNCTION hr.allocate_challan_month(p_challan bigint, p_month date, p_employees bigint[] DEFAULT NULL::bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c hr.challan; m1 date := date_trunc('month', p_month)::date; q1 date; v_cap numeric; v_need numeric; v_n int; v_ded date;
begin
  select * into c from hr.challan where id = p_challan for update;
  if not found or not hr._challan_ok(c.org_id) then raise exception 'Challan not found'; end if;
  if c.kind <> 'tds' then raise exception 'Only a TDS challan is allocated to people'; end if;
  if c.void_at is not null then raise exception 'A cancelled challan cannot be changed'; end if;
  if exists (select 1 from hr.tds_filing f where f.org_id = c.org_id and f.fy_start = c.fy_start and f.quarter = c.quarter) then
    raise exception 'The return for this quarter is filed (its token number is recorded). Clear the token first if it has to be corrected.'; end if;
  q1 := (c.fy_start + make_interval(months => (c.quarter - 1) * 3))::date;
  if m1 < q1 or m1 >= (q1 + interval '3 months')::date then raise exception 'That month is outside the quarter this challan belongs to'; end if;
  v_ded := (m1 + interval '1 month' - interval '1 day')::date;
  select c.tax_amt - coalesce(sum(amount), 0) into v_cap from hr.challan_alloc where challan_id = p_challan;
  create temp table if not exists _alloc_need (employee_id bigint, need numeric) on commit drop;
  delete from _alloc_need where true;
  insert into _alloc_need
    select l.employee_id, l.tds - coalesce((select sum(a.amount) from hr.challan_alloc a where a.org_id = l.org_id and a.employee_id = l.employee_id and a.month = l.month), 0)
    from hr.stat_ledger l
    where l.org_id = c.org_id and l.month = m1 and l.tds > 0 and (p_employees is null or l.employee_id = any (p_employees));
  delete from _alloc_need where need <= 0;
  select coalesce(sum(need), 0), count(*) into v_need, v_n from _alloc_need;
  if v_n = 0 then return jsonb_build_object('people', 0, 'amount', 0); end if;
  if v_need > v_cap then
    raise exception 'This challan has room for % but % of tax for that month is not yet on a challan. Raise the challan amount, or choose people one by one.', v_cap, v_need;
  end if;
  insert into hr.challan_alloc (org_id, challan_id, employee_id, month, amount, deducted_on)
    select c.org_id, p_challan, n.employee_id, m1, n.need, v_ded from _alloc_need n
  on conflict (challan_id, employee_id, month) do update set amount = hr.challan_alloc.amount + excluded.amount;
  return jsonb_build_object('people', v_n, 'amount', v_need);
end $function$
;
