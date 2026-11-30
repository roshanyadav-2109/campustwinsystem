-- Self-test for 0322 (compare tax regimes). Run via scripts/dry-run.py (rolls back).
create or replace function pg_temp.as_(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true)
$$;
do $$
declare
  fy date := '2025-04-01'; j jsonb; k jsonb; ok boolean;
  uw uuid; up uuid; ue uuid; uf uuid; o uuid; e1 bigint; e2 bigint;
  c_old jsonb := '{"sec_80c":150000,"sec_80ccd1b":50000,"sec_80d_self":25000,"hp_interest":200000}';
begin
  -- 1. rebate edge: gross 12.75 lakh = taxable 12 lakh in the new regime, no tax; gross 13 lakh, marginal relief caps tax at the excess over 12 lakh (25,000) + 4% cess
  j := hr._tax_cmp_regime(fy, 'new', 'all', false, '{}', 0, 0, 0, 0, 0, 1275000, 12, 0);
  if (j->>'taxable')::numeric <> 1200000 or (j->>'total_tax')::numeric <> 0 or (j->>'rebate')::numeric <> 60000 then raise exception 'T1 %', j; end if;
  j := hr._tax_cmp_regime(fy, 'new', 'all', false, '{}', 0, 0, 0, 0, 0, 1300000, 12, 0);
  if (j->>'taxable')::numeric <> 1225000 or (j->>'total_tax')::numeric <> 26000 then raise exception 'T2 %', j; end if;
  -- 2. new regime better: 20 lakh, deductions 4.75 lakh in old. new 192,400 (185,000 + 4% cess); old 280,800 (270,000 + cess)
  j := hr._tax_cmp_regime(fy, 'new', 'all', false, c_old, 0, 0, 0, 0, 0, 2000000, 12, 0);
  k := hr._tax_cmp_regime(fy, 'old', 'all', false, c_old, 0, 0, 0, 0, 0, 2000000, 12, 0);
  if (j->>'total_tax')::numeric <> 192400 or (k->>'total_tax')::numeric <> 280800 or (k->>'deductions')::numeric <> 475000 or (k->>'taxable')::numeric <> 1525000 then raise exception 'T3 % %', j, k; end if;
  if (j->>'monthly_tds')::numeric <> 16033 then raise exception 'T3b %', j; end if;
  j := hr._tax_cmp_regime(fy, 'new', 'all', false, c_old, 0, 0, 0, 0, 0, 2000000, 6, 40000);
  if (j->>'monthly_tds')::numeric <> 25400 then raise exception 'T3c %', j; end if;
  -- 3. old better: 15 lakh, metro rent 3.6 lakh (HRA exempt 3 lakh), basic 6 lakh. old 775,000 deductions -> taxable 725,000 -> 59,800; new 97,500
  j := hr._tax_cmp_regime(fy, 'new', 'all', true, c_old || '{"hra_rent":360000}', 0, 0, 600000, 300000, 0, 1500000, 12, 0);
  k := hr._tax_cmp_regime(fy, 'old', 'all', true, c_old || '{"hra_rent":360000}', 0, 0, 600000, 300000, 0, 1500000, 12, 0);
  if (j->>'total_tax')::numeric <> 97500 or (k->>'total_tax')::numeric <> 59800 or (k->>'hra_exempt')::numeric <> 300000 or (k->>'deductions')::numeric <> 775000 then raise exception 'T4 % %', j, k; end if;
  -- 4. senior citizen (old regime): 8 lakh, only the standard deduction; senior slabs 62,400 against 65,000 for the general band
  j := hr._tax_cmp_regime(fy, 'old', 'senior', false, '{}', 0, 0, 0, 0, 0, 800000, 12, 0);
  k := hr._tax_cmp_regime(fy, 'old', 'all', false, '{}', 0, 0, 0, 0, 0, 800000, 12, 0);
  if (j->>'total_tax')::numeric <> 62400 or (k->>'total_tax')::numeric <> 65000 then raise exception 'T5 % %', j, k; end if;
  -- 5. matches the engine to the rupee
  if (hr._tax_cmp_regime(fy, 'old', 'senior', false, '{}', 0, 0, 0, 0, 0, 800000, 12, 0)->>'total_tax')::numeric <> hr.income_tax(fy, 'old', 750000, 'senior') then raise exception 'T6'; end if;
  -- 6. 80C counts the PF and is capped at 1.5 lakh
  j := hr._tax_cmp_regime(fy, 'old', 'all', false, '{"sec_80c":100000}', 80000, 0, 0, 0, 0, 1000000, 12, 0);
  if (j->>'d80c')::numeric <> 150000 then raise exception 'T7 %', j; end if;

  -- permissions
  select id into uw from auth.users order by created_at limit 1;
  select id into up from auth.users where id <> uw order by created_at limit 1;
  select id into ue from auth.users where id not in (uw, up) order by created_at limit 1;
  select id into uf from auth.users where id not in (uw, up, ue) order by created_at limit 1;
  if uf is null then raise exception 'SETUP: need four logins'; end if;
  insert into core.organisation (name, kind) values ('Sample - HR tax compare', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, uw, 'owner');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Tax', 'Karnataka');
  insert into hr.role_grant (org_id, user_id, role) values (o, up, 'payroll');
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o, 'E1', 'Esha', ue, '2020-01-01') returning id into e1;
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o, 'E2', 'Farid', uf, '2020-01-01') returning id into e2;
  perform pg_temp.as_(ue);
  j := hr.tax_compare(o, e1, fy, '{"items":{"sec_80c":150000}}');
  if j->'old' is null or j->'new' is null or j->>'better' is null then raise exception 'P1 %', j; end if;
  ok := false; begin perform hr.tax_compare(o, e2, fy, null); exception when others then ok := true; end;
  if not ok then raise exception 'P2: an employee saw someone else'; end if;
  perform pg_temp.as_(up);
  perform hr.tax_compare(o, e2, fy, null);
  if not exists (select 1 from hr.access_event where org_id = o and entity = 'tax_compare') then raise exception 'P3: no access log'; end if;
  perform pg_temp.as_(uw);
  ok := false; begin perform hr.tax_compare(o, e2, fy, null); exception when others then ok := true; end;
  if not ok then raise exception 'P4: owner saw pay'; end if;
  perform set_config('request.jwt.claims', '', true);
  ok := false; begin perform hr.tax_compare(o, e2, fy, null); exception when others then ok := true; end;
  if not ok then raise exception 'P5: no login'; end if;
  if has_function_privilege('anon', 'hr.tax_compare(uuid,bigint,date,jsonb)', 'execute') or has_function_privilege('authenticated', 'hr._tax_cmp_regime(date,text,text,boolean,jsonb,numeric,numeric,numeric,numeric,numeric,numeric,integer,numeric)', 'execute') then
    raise exception 'P6: grants';
  end if;
  delete from core.organisation where id = o;
end $$;
