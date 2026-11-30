-- 0322: compare tax regimes (read-only; uses the live tax engine without changing it)
begin;

-- one regime from explicit inputs; mirrors hr._tax_deductions but takes the amounts from a map {code: amount} so "what if" values can be tried
create or replace function hr._tax_cmp_regime(p_fy date, p_regime text, p_band text, p_metro boolean, p_items jsonb,
  p_pf numeric, p_pt numeric, p_basic numeric, p_hra numeric, p_nps numeric, p_tproj numeric, p_m_left integer, p_done_tds numeric)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare prm hr.tax_param; it record; d80c numeric := 0; other numeric := 0; hra numeric := 0; rent numeric := 0; nps numeric := coalesce(p_nps, 0);
        capn numeric; cap80c numeric; total numeric; inc numeric; rd numeric; base numeric; core numeric; tot numeric; pre numeric; cess numeric;
        cesspct numeric; ml integer := greatest(coalesce(p_m_left, 1), 1);
begin
  select * into prm from hr.tax_param where regime = p_regime and effective_from <= p_fy order by effective_from desc limit 1;
  if not found then raise exception 'No tax rules for the % regime', p_regime; end if;
  for it in
    select x.key as code, x.value::numeric as amt, s.cap, s.regime as sreg, s.kind
      from jsonb_each_text(coalesce(p_items, '{}'::jsonb)) x
      join lateral (select * from hr.tax_section q where q.code = x.key and q.effective_from <= p_fy order by q.effective_from desc limit 1) s on true
  loop
    if it.code = 'sec_80ccd2' then null;
    elsif it.kind = 'rent' then rent := it.amt;
    elsif p_regime = 'old' or it.sreg = 'both' then
      if it.code = 'sec_80c' then d80c := d80c + it.amt; else other := other + least(it.amt, coalesce(it.cap, it.amt)); end if;
    end if;
  end loop;
  if nps > 0 then
    capn := coalesce(hr.rate(case when p_regime = 'old' then 'nps_er_cap_old' else 'nps_er_cap_new' end, p_fy), case when p_regime = 'old' then 10 else 14 end);
    nps := least(nps, round(coalesce(p_basic, 0) * capn / 100));
  end if;
  if p_regime = 'old' then
    select cap into cap80c from hr.tax_section where code = 'sec_80c' and effective_from <= p_fy order by effective_from desc limit 1;
    d80c := least(d80c + coalesce(p_pf, 0), coalesce(cap80c, d80c + coalesce(p_pf, 0)));
    if rent > 0 and coalesce(p_hra, 0) > 0 then
      hra := greatest(0, least(p_hra, rent - 0.1 * coalesce(p_basic, 0), coalesce(p_basic, 0) * case when p_metro then 0.5 else 0.4 end));
    end if;
    total := prm.std_deduction + hra + d80c + other + coalesce(p_pt, 0) + nps;
  else
    d80c := 0; total := prm.std_deduction + other + nps;
  end if;
  rd := coalesce(hr.rate('tax_round_to', p_fy), 0);
  inc := greatest(p_tproj - total, 0);
  if rd > 1 then inc := round(inc / rd) * rd; end if;
  base := hr._slab_tax(p_fy, p_regime, inc, p_band);
  core := hr._tax_core(p_fy, p_regime, inc, p_band);
  tot := hr.income_tax(p_fy, p_regime, inc, p_band);
  cesspct := coalesce(hr.rate('tax_cess_pct', p_fy), 0);
  pre := round(tot / (1 + cesspct / 100));
  cess := tot - pre;
  return jsonb_build_object('regime', p_regime, 'projected_income', p_tproj, 'std', prm.std_deduction, 'hra_exempt', hra, 'd80c', d80c, 'other', other,
    'pt', case when p_regime = 'old' then coalesce(p_pt, 0) else 0 end, 'nps', nps, 'deductions', total, 'taxable', inc,
    'slab_tax', base, 'rebate', base - core, 'surcharge', greatest(pre - core, 0), 'cess', cess, 'total_tax', tot,
    'monthly_tds', greatest(round((tot - coalesce(p_done_tds, 0)) / ml), 0));
end $$;
revoke all on function hr._tax_cmp_regime(date, text, text, boolean, jsonb, numeric, numeric, numeric, numeric, numeric, numeric, integer, numeric) from public, anon, authenticated;

create or replace function hr.tax_compare(p_org uuid, p_employee bigint, p_fy date, p_whatif jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; d hr.tax_declaration; ob hr.opening_balance; y record; ep hr.employee_pay; ss hr.stat_setting; lr hr.stat_ledger;
  m1 date; fy_end date; m_left int; ob_n int := 0; ob_pf numeric := 0; ob_pt numeric := 0; band text; metro boolean;
  tax_reg numeric := 0; basic_c numeric := 0; hra_c numeric := 0; nps_c numeric := 0; pfw numeric := 0; pf_m numeric := 0; pt_m numeric := 0;
  v_oneoff text[]; tproj numeric; perq numeric := 0; items jsonb := '{}'::jsonb; whatif jsonb; list jsonb; done_tds numeric;
  ann_pf numeric; ann_pt numeric; ann_basic numeric; ann_hra numeric; ann_nps numeric; o jsonb; n jsonb; cur text; locked boolean;
begin
  if auth.uid() is null then raise exception 'You cannot see salary figures'; end if;
  if extract(month from p_fy) <> 4 or extract(day from p_fy) <> 1 then raise exception 'The year must start on 1 April'; end if;
  perform hr.require_pay_access(p_org, p_employee, 'tax_compare');
  select * into e from hr.employee where org_id = p_org and id = p_employee;
  if not found then raise exception 'Employee not found'; end if;
  fy_end := (p_fy + interval '1 year')::date;
  select * into ss from hr.stat_setting where org_id = p_org;
  v_oneoff := coalesce(ss.oneoff_codes, array['BONUS', 'ARREARS', 'ENCASH', 'ONEOFF', 'INCENTIVE']);
  select max(l.month) into m1 from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee and l.month >= p_fy and l.month < fy_end;
  m1 := case when m1 is not null then (m1 + interval '1 month')::date
             else least(greatest(date_trunc('month', hr.today())::date, p_fy), (fy_end - interval '1 month')::date) end;
  if m1 >= fy_end then m1 := (fy_end - interval '1 month')::date; end if;
  select coalesce(sum(l.taxable), 0) as taxable, coalesce(sum(l.tds), 0) as tds, coalesce(sum(l.pt), 0) as pt, coalesce(sum(l.pf_ee + l.vpf), 0) as pf,
         count(*)::int as n, coalesce(sum(l.nps_er), 0) as nps
    into y from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee and l.month >= p_fy and l.month < m1;
  select * into d from hr.tax_declaration where org_id = p_org and employee_id = p_employee and fy_start = p_fy;
  select * into ob from hr.opening_balance b where b.org_id = p_org and b.employee_id = p_employee and b.fy_start = p_fy and b.as_of <= m1;
  if found then
    ob_pf := ob.ytd_pf; ob_pt := ob.ytd_pt;
    ob_n := (extract(year from ob.as_of)::int - extract(year from ob.fy_start)::int) * 12 + extract(month from ob.as_of)::int - extract(month from ob.fy_start)::int;
  end if;
  m_left := greatest((extract(year from fy_end)::int - extract(year from m1)::int) * 12 + extract(month from fy_end)::int - extract(month from m1)::int, 1);
  if e.date_of_leaving is not null and e.date_of_leaving >= m1 and e.date_of_leaving < fy_end then
    m_left := greatest(least(m_left, (extract(year from e.date_of_leaving)::int - extract(year from m1)::int) * 12
                                     + extract(month from e.date_of_leaving)::int - extract(month from m1)::int + 1), 1);
  end if;
  -- current monthly pay structure
  select * into ep from hr.employee_pay x where x.org_id = p_org and x.employee_id = p_employee and x.effective_from <= (m1 + interval '1 month - 1 day')::date
   order by x.effective_from desc limit 1;
  if found then
    select coalesce(sum(pl.amount) filter (where c.kind = 'earning' and c.taxable and c.code <> all (v_oneoff)), 0),
           coalesce(sum(pl.amount) filter (where c.kind = 'earning' and (c.role in ('basic', 'da') or (c.role is null and c.code in ('BASIC', 'DA')))), 0),
           coalesce(sum(pl.amount) filter (where c.kind = 'earning' and (c.role = 'hra' or (c.role is null and c.code = 'HRA'))), 0),
           coalesce(sum(pl.amount) filter (where c.kind = 'earning' and c.role = 'nps_er'), 0),
           coalesce(sum(pl.amount) filter (where c.kind = 'earning' and c.pf_wage), 0)
      into tax_reg, basic_c, hra_c, nps_c, pfw
      from hr._pay_lines(p_org, m1, array[ep.id]) pl join hr.pay_component c on c.id = pl.component_id;
  end if;
  select * into lr from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee and l.month < m1 order by l.month desc limit 1;
  if found then pf_m := lr.pf_ee + lr.vpf; pt_m := lr.pt;
  elsif coalesce(e.pf_applicable, false) then pf_m := round(case when coalesce((select x.pf_wage_mode from hr.employee_stat x where x.org_id = p_org and x.employee_id = p_employee), 'ceiling') = 'actual' then pfw
                                           else hr._capped('pf_wage_ceiling', pfw, m1) end * coalesce(hr.rate('pf_employee_pct', m1), 12) / 100); end if;
  perq := coalesce(hr._loan_perq_future(p_org, p_employee, (m1 + interval '1 month')::date, fy_end), 0);
  tproj := coalesce(d.prev_income, 0) + y.taxable + tax_reg * m_left + perq;
  ann_pf := y.pf + ob_pf + pf_m * m_left; ann_pt := y.pt + ob_pt + pt_m * m_left;
  ann_basic := basic_c * (m_left + y.n + ob_n); ann_hra := hra_c * (m_left + y.n + ob_n); ann_nps := y.nps + nps_c * m_left;
  band := case when e.date_of_birth is null then 'all' when e.date_of_birth + interval '80 years' < fy_end then 'super'
               when e.date_of_birth + interval '60 years' < fy_end then 'senior' else 'all' end;
  metro := coalesce(case when p_whatif ? 'metro' then (p_whatif ->> 'metro')::boolean end, d.metro, false);
  done_tds := coalesce(d.prev_tds, 0) + y.tds;
  -- saved declaration: what the engine counts (proved stage: verified amounts only; otherwise declared), minus rejected
  if d.id is not null then
    select coalesce(jsonb_object_agg(i.code, case when d.stage = 'proved' then coalesce(i.verified_amount, 0) else i.declared_amount end), '{}'::jsonb) into items
      from hr.tax_decl_item i where i.declaration_id = d.id and i.status <> 'rejected';
    select coalesce(jsonb_agg(jsonb_build_object('code', i.code, 'label', s.label, 'declared', i.declared_amount, 'verified', i.verified_amount, 'status', i.status,
             'counted', coalesce((items ->> i.code)::numeric, 0)) order by s.sort, i.code), '[]'::jsonb) into list
      from hr.tax_decl_item i left join lateral (select x.label, x.sort from hr.tax_section x where x.code = i.code order by x.effective_from desc limit 1) s on true
     where i.declaration_id = d.id;
  else list := '[]'::jsonb; end if;
  whatif := coalesce(p_whatif -> 'items', '{}'::jsonb);
  if jsonb_typeof(whatif) <> 'object' then whatif := '{}'::jsonb; end if;
  items := items || whatif;
  o := hr._tax_cmp_regime(p_fy, 'old', band, metro, items, ann_pf, ann_pt, ann_basic, ann_hra, ann_nps, tproj, m_left, done_tds);
  n := hr._tax_cmp_regime(p_fy, 'new', band, metro, items, ann_pf, ann_pt, ann_basic, ann_hra, ann_nps, tproj, m_left, done_tds);
  cur := coalesce(d.regime, 'new');
  locked := hr._regime_locked(p_org, p_fy) and not hr._stat_write_ok(p_org);
  return jsonb_build_object('employee', e.full_name, 'code', e.code, 'fy', p_fy, 'current_regime', cur, 'locked', locked, 'lock_month', ss.regime_lock_month,
    'months_left', m_left, 'from_month', m1, 'band', band, 'metro', metro, 'prev_income', coalesce(d.prev_income, 0), 'prev_tds', coalesce(d.prev_tds, 0),
    'ytd_taxable', y.taxable, 'ytd_tds', y.tds, 'monthly_taxable', tax_reg, 'projected_income', tproj, 'stage', d.stage, 'items', list, 'whatif', whatif,
    'old', o, 'new', n, 'better', case when (o ->> 'total_tax')::numeric < (n ->> 'total_tax')::numeric then 'old' else 'new' end,
    'saving', abs((o ->> 'total_tax')::numeric - (n ->> 'total_tax')::numeric));
end $$;
revoke all on function hr.tax_compare(uuid, bigint, date, jsonb) from public, anon;
grant execute on function hr.tax_compare(uuid, bigint, date, jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
