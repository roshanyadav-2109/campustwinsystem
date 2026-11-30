-- 0305: Professional Tax for every Indian state and union territory, as effective-dated DATA (hr.pt_rule / hr.pt_slab).
-- Labour Welfare Fund is NOT here: it is loaded by 0306. No calculation code changes: monthly and half-yearly rules, a
-- special month (the month that trues the year up to its yearly total) and a "levies = false" rule already cover every state.
-- Research 30 Nov 2026. Almost every source is SECONDARY (greytHR, Zoho Payroll, SGCMS, Akrivia, SCC Online, Taxgarden,
-- payrolltool, frappe/india-payroll PR 113); the official gazettes were not reachable, so a CA must confirm each state before
-- first live use. Each source line below says what was used and what conflicted.
-- Annual-income states (MP, Bihar, Odisha, Jharkhand, Manipur) are loaded as the monthly equivalent (annual slab / 12), with the
-- special month making the twelve months add up to the yearly tax.

create or replace function hr._load_pt(p_state text, p_from date, p_freq text, p_months smallint[], p_cap numeric, p_special int, p_source text, p_slabs jsonb)
returns void language plpgsql set search_path = '' as $$
declare r bigint; s jsonb;
begin
  insert into hr.pt_rule (state, effective_from, frequency, collect_months, annual_cap, special_month, source)
    values (p_state, p_from, p_freq, p_months, p_cap, p_special::smallint, p_source)
    on conflict (state, effective_from) do nothing returning id into r;
  if r is null then return; end if;
  for s in select * from jsonb_array_elements(p_slabs) loop
    insert into hr.pt_slab (rule_id, gender, wage_from, wage_below, amount, special_amount)
      values (r, 'any', (s ->> 0)::numeric, (s ->> 1)::numeric, (s ->> 2)::numeric, (s ->> 3)::numeric);
  end loop;
end $$;

-- slab row = [wage_from, wage_below (null = no limit), amount, special_amount (null = same as amount)]

-- ---------------------------------------------------------------- Kerala: half-yearly, slab on the half-year's earnings
select hr._load_pt('Kerala', '2024-10-01', 'half_yearly', array[9, 3]::smallint[], 2500, null,
  'Kerala LSGD notification 1149/2024/LSGD of 27 Jun 2024, in force 1 Oct 2024 (SECONDARY: sgcms.com/regulatory-updates/professional-tax-kerala, ascent-hr.com, greytHR notification page; Zoho and vakilsearch still show the older 120/180 schedule, ignored). Levied by each local body, so rates can differ by panchayat/municipality/corporation; this is the standard schedule. Months of deduction (Sep, Mar) follow the half-year ends: not verified.',
  '[[0,12000,0,null],[12000,18000,320,null],[18000,30000,450,null],[30000,45000,600,null],[45000,100000,750,null],[100000,125000,1000,null],[125000,null,1250,null]]');

-- ---------------------------------------------------------------- Madhya Pradesh: annual slab / 12, March trues up (2,000 and 2,500 a year)
select hr._load_pt('Madhya Pradesh', '2013-04-01', 'monthly', null, 2500, 3,
  'MP Vritti Kar Adhiniyam 1995, schedule (SECONDARY: bankbazaar MP page Jul 2026, Zoho Payroll, frappe/india-payroll PR 113; effective date not verified). CONFLICT: bankbazaar shows 167 for 25,001-33,333, Zoho/frappe 166 with 174 in March (= 2,000 a year); 166/174 loaded. Top slab 208, March 212 (= 2,500).',
  '[[0,18751,0,0],[18751,25001,125,125],[25001,33334,166,174],[33334,null,208,212]]');

-- ---------------------------------------------------------------- Odisha: levied until 31 Mar 2026, repealed from 1 Apr 2026
select hr._load_pt('Odisha', '2000-04-01', 'monthly', null, 2500, 3,
  'Odisha State Tax on Professions, Trades, Callings and Employments Act 2000, yearly income bands as monthly: up to 1,60,000 nil, to 3,00,000 125 a month, above 200 a month and 300 in the 12th month (March) (SECONDARY: greytHR Odisha FAQ, Zoho, Tally). Effective date not verified (sentinel). 200x11+300 = 2,500.',
  '[[0,13334,0,0],[13334,25001,125,125],[25001,null,200,300]]');
insert into hr.pt_rule (state, effective_from, levies, source)
  values ('Odisha', '2026-04-01', false,
  'Odisha State Tax on Professions, Trades, Callings and Employment (Repeal) Ordinance 2026, notified 21 Apr 2026, repeals the 2000 Act from 1 Apr 2026; dues for earlier periods stay recoverable (SECONDARY: scconline.com 23 Apr 2026, greytHR FAQ, Deccan Chronicle, frappe PR 113). An ordinance must later become an Act: watch the Odisha Gazette.')
  on conflict (state, effective_from) do nothing;

-- ---------------------------------------------------------------- Assam: revised from 1 Apr 2025 (old schedule kept for history)
select hr._load_pt('Assam', '2013-04-01', 'monthly', null, 2500, null,
  'Assam Professions, Trades, Callings and Employments Taxation Act 1947, schedule before 1 Apr 2025 (SECONDARY: greytHR wiki Assam page; effective date not verified, sentinel).',
  '[[0,10001,0,null],[10001,15000,150,null],[15000,25000,180,null],[25000,null,208,null]]');
select hr._load_pt('Assam', '2025-04-01', 'monthly', null, 2500, null,
  'Assam Finance (Taxation) Dept notification eCF No. 169350/124, w.e.f. 1 Apr 2025: nil up to 15,000, 180 for 15,001-24,999, 208 from 25,000 (SECONDARY: greytHR freshdesk article 1060000142757, SGCMS, simpliance; notification date given as 1 or 2 Apr 2025; the greytHR wiki page still shows the old 10,000/150 schedule: ignored).',
  '[[0,15001,0,null],[15001,25000,180,null],[25000,null,208,null]]');

-- ---------------------------------------------------------------- Bihar: yearly tax on yearly income, loaded as monthly equivalent
select hr._load_pt('Bihar', '2013-04-01', 'monthly', null, 2500, 3,
  'Bihar Tax on Professions, Trades, Callings and Employments Act 2011: yearly income up to 3,00,000 nil, to 5,00,000 1,000, to 10,00,000 2,000, above 2,500 a year (SECONDARY: Zoho Payroll, frappe PR 113; effective date not verified). Loaded as monthly wage / 12 with the year trued up in March (83x11+87 = 1,000; 167x11+163 = 2,000; 208x11+212 = 2,500). Legally the tax is assessed on the whole year and paid once (by 30 Nov): a CA must confirm monthly recovery is acceptable.',
  '[[0,25001,0,0],[25001,41667,83,87],[41667,83334,167,163],[83334,null,208,212]]');

-- ---------------------------------------------------------------- Jharkhand
select hr._load_pt('Jharkhand', '2011-04-01', 'monthly', null, 2500, 3,
  'Jharkhand State Tax on Professions, Trades, Callings and Employments Act 2011: monthly up to 25,000 nil, to 41,666 100, to 66,666 150, to 83,333 175, above 208 with 212 in March (SECONDARY: greytHR wiki and FAQ; frappe PR 113). Zoho/Factohr show the same slabs as yearly income (3L/5L/8L/10L, 1,200/1,800/2,100/2,500): the same tax, so no real conflict. Some pages (vakilsearch, indiafilings 10,000/15,000 table) differ and were ignored.',
  '[[0,25001,0,0],[25001,41667,100,100],[41667,66667,150,150],[66667,83334,175,175],[83334,null,208,212]]');

-- ---------------------------------------------------------------- Punjab (State Development Tax)
select hr._load_pt('Punjab', '2018-04-01', 'monthly', null, 2400, null,
  'Punjab State Development Tax Act 2018: 200 a month above 20,833 a month (2,50,000 a year), 2,400 a year (SECONDARY: Zoho Payroll, startupgrantsindia, saralpaypack). CONFLICT: salarybox and some blogs say Punjab levies no PT (it is a "development tax", not called PT); sources also differ on whether only income-tax payers are covered. Effective date approximate.',
  '[[0,20834,0,null],[20834,null,200,null]]');

-- ---------------------------------------------------------------- Puducherry: half-yearly
select hr._load_pt('Puducherry', '2017-07-04', 'half_yearly', array[9, 3]::smallint[], 2500, null,
  'Puducherry Municipalities Act 1973 / Village and Commune Panchayats Act 1973, minimum rates revised by GO of 4 Jul 2017 (official scan finance.py.gov.in/sites/default/files/proftaxgo04jul17.pdf was not machine-readable); slabs on half-year income from greytHR FAQ 1060000050171 and Zoho (SECONDARY). Months of deduction not verified: Zoho says due 31 Jul / 31 Jan, myndsolution says 30 Sep / 31 Mar; Sep and Mar loaded.',
  '[[0,100000,0,null],[100000,200001,250,null],[200001,300001,500,null],[300001,400001,750,null],[400001,500001,1000,null],[500001,null,1250,null]]');

-- ---------------------------------------------------------------- Meghalaya
select hr._load_pt('Meghalaya', '2013-04-01', 'monthly', null, 2500, null,
  'Meghalaya Professions, Trades, Callings and Employments Taxation Act 1947 (SECONDARY: Zoho Payroll table, frappe PR 113 which added the 37,501-41,666 / 200 band; effective date not verified). CONFLICT: indiafilings shows a different 4-band table (41.67/83.33/208.33): ignored.',
  '[[0,4167,0,null],[4167,6251,16.5,null],[6251,8334,25,null],[8334,12501,41.5,null],[12501,16667,62.5,null],[16667,20834,83.33,null],[20834,25001,104.16,null],[25001,29167,125,null],[29167,33334,150,null],[33334,37501,175,null],[37501,41667,200,null],[41667,null,208,null]]');

-- ---------------------------------------------------------------- Tripura
select hr._load_pt('Tripura', '2013-04-01', 'monthly', null, 2500, null,
  'Tripura Professions, Trades, Callings and Employments Taxation Act 1979: up to 7,500 nil, to 15,000 150, above 208 (SECONDARY: Zoho Payroll, frappe PR 113; effective date not verified). CONFLICT: indiafilings shows 5,000/7,000/9,000 bands: ignored.',
  '[[0,7501,0,null],[7501,15001,150,null],[15001,null,208,null]]');

-- ---------------------------------------------------------------- Sikkim
select hr._load_pt('Sikkim', '2013-04-01', 'monthly', null, 2400, null,
  'Sikkim Professions, Trades, Callings and Employments Taxation Act 2008: up to 20,000 nil, to 30,000 125, to 40,000 150, above 200 (SECONDARY: Zoho Payroll; effective date not verified).',
  '[[0,20001,0,null],[20001,30001,125,null],[30001,40001,150,null],[40001,null,200,null]]');

-- ---------------------------------------------------------------- Mizoram
select hr._load_pt('Mizoram', '2013-04-01', 'monthly', null, 2500, null,
  'Mizoram Professions, Trades, Callings and Employments Taxation Act 1996: up to 5,000 nil, 75, 120, 150, 180, above 15,000 208 (SECONDARY: Zoho Payroll; effective date not verified). Zoho also says it is paid yearly by 30 June; deducted monthly here.',
  '[[0,5001,0,null],[5001,8001,75,null],[8001,10001,120,null],[10001,12001,150,null],[12001,15001,180,null],[15001,null,208,null]]');

-- ---------------------------------------------------------------- Nagaland
select hr._load_pt('Nagaland', '2013-04-01', 'monthly', null, 2500, null,
  'Nagaland Professions, Trades, Callings and Employments Taxation Act 1968: up to 4,000 nil, 35, 75, 110, 180, above 12,000 208 (SECONDARY: Zoho Payroll; effective date not verified).',
  '[[0,4001,0,null],[4001,5001,35,null],[5001,7001,75,null],[7001,9001,110,null],[9001,12001,180,null],[12001,null,208,null]]');

-- ---------------------------------------------------------------- Manipur: yearly bands as monthly equivalents
select hr._load_pt('Manipur', '2013-04-01', 'monthly', null, 2500, 3,
  'Manipur State Tax on Professions, Trades, Callings and Employment Act: monthly up to 4,250 nil, to 6,250 100, to 8,333 167, to 10,416 200, above 208 with 212 (SECONDARY: greytHR FAQ 1060000050176; Zoho shows the same as yearly 50,000/75,000/1,00,000/1,25,000 = 1,200/2,000/2,400/2,500). CONFLICT: calcguru/factohr show a Maharashtra-like 7,500/10,000 schedule: ignored. March trues the year up (167x11+163 = 2,000; 208x11+212 = 2,500). Effective date not verified.',
  '[[0,4251,0,0],[4251,6251,100,100],[6251,8334,167,163],[8334,10417,200,200],[10417,null,208,212]]');

-- ---------------------------------------------------------------- West Bengal: new schedule for salaries from 1 Oct 2026 (the 2013 rule stays for earlier months)
select hr._load_pt('West Bengal', '2026-10-01', 'monthly', null, 2500, null,
  'West Bengal Finance (Revenue) Dept notification No. 1607-F.T. of 16 Sep 2026 substituting the Schedule of the 1979 Act: salary for October 2026 onwards; up to 20,000 nil, to 30,000 100, to 50,000 140, to 1,00,000 170, above 208; September 2026 salary keeps the old slabs (SECONDARY: payrolltool.in, praansconsultech, frappe PR 113 citing SGCMS). CONFLICT: one source cites Notification 756-L of 7 Aug 2026; the 1607-F.T. figures were repeated by three sources. No special month found.',
  '[[0,20001,0,null],[20001,30001,100,null],[30001,50001,140,null],[50001,100001,170,null],[100001,null,208,null]]');

-- ---------------------------------------------------------------- No Professional Tax
insert into hr.pt_rule (state, effective_from, levies, source) values
  ('Arunachal Pradesh', '1990-01-01', false, 'No PT levied (SECONDARY: greytHR wiki lists it under not applicable, IDFC First, Razorpay; greytHR wiki also links an Act for it, so a CA should confirm)'),
  ('Jammu and Kashmir', '1990-01-01', false, 'No PT levied (SECONDARY: Razorpay, bankbazaar, IDFC First; greytHR wiki lists a J&K Act link, so a CA should confirm)'),
  ('Chhattisgarh', '1990-01-01', false, 'Chhattisgarh Vritti Kar Adhiniyam 1995 exists but salaried employees are exempt by notification since 1 Apr 2011, so no employer deduction (SECONDARY: Taxgarden 2026 guide, NavoraHR 2026-27). CONFLICT: Zoho Payroll, Godigit and indiafilings still show slabs (130/150/200/208 on yearly 1L-2.5L); exemption loaded, reversible administratively: CA to confirm.')
  on conflict (state, effective_from) do nothing;

-- Re-verified against Zoho Payroll PT rules page, 30 Nov 2026: Maharashtra, Karnataka, Tamil Nadu, Andhra Pradesh, Telangana,
-- Gujarat slabs match (Zoho shows Maharashtra women nil only up to 10,000; the loaded 25,000 limit was left, CA to confirm).
-- No-PT rows from 0278 (Delhi, Uttar Pradesh, Haryana, Rajasthan, Himachal Pradesh, Uttarakhand, Ladakh, Chandigarh, Andaman and
-- Nicobar, Dadra and Nagar Haveli and Daman and Diu, Lakshadweep, Goa) agree with greytHR wiki and Zoho (SECONDARY).

drop function hr._load_pt(text, date, text, smallint[], numeric, int, text, jsonb);
