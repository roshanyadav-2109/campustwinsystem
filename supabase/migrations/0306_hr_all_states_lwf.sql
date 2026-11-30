-- 0306: Labour Welfare Fund rules for every Indian state / UT that collects one (effective-dated DATA in hr.lwf_rule).
-- Calculation: hr._stat_calc (behind hr.statutory_for_run) already charges the rule in its collect months (monthly rules every month). This adds
-- one pattern it lacked: an amount that is a percentage of wages with a cap (Haryana), via four new nullable columns.
-- The function is patched from its LIVE definition (pg_get_functiondef + one string replace), so any parallel change to it
-- (e.g. Professional Tax work) is kept.
-- Source type per row: "official" = government / board / gazette page; "secondary" = payroll vendor or law-firm note.
-- All amounts are per employee per collection (half-yearly rows: per half-year; yearly: per year; monthly: per month).
-- NOT modelled (CA points): minimum employer amount per establishment (MP Rs 2,500 / Chhattisgarh Rs 1,500 per half-year),
-- supervisory-wage exclusions (MP/AP/Telangana Rs 1,600, Maharashtra Rs 3,500, TN Rs 15,000), establishment-size thresholds,
-- the state-government share, and Kerala's second regime (Shops and Commercial Establishments Workers Welfare Fund Rs 50 + Rs 50
-- monthly; IT/ITES Rs 100 + Rs 100 monthly) which cannot be told apart by state alone.
-- States/UTs with no LWF loaded (none collected per every source read, none loaded): Uttar Pradesh, Rajasthan, Bihar, Jharkhand,
-- Himachal Pradesh, Uttarakhand, Puducherry, Jammu and Kashmir, Ladakh, Assam, Sikkim and the other north-eastern states,
-- Andaman and Nicobar, Lakshadweep, Dadra and Nagar Haveli and Daman and Diu. (UP, HP, Uttarakhand, Bihar have LWF Acts on paper;
-- no source gave a collected rate. Add a row here when one is confirmed.)

alter table hr.lwf_rule
  add column if not exists employee_pct numeric check (employee_pct is null or employee_pct >= 0),   -- % of the month's gross; overrides employee_amount
  add column if not exists employer_pct numeric check (employer_pct is null or employer_pct >= 0),
  add column if not exists employee_cap numeric check (employee_cap is null or employee_cap >= 0),   -- ceiling for the percentage amount
  add column if not exists employer_cap numeric check (employer_cap is null or employer_cap >= 0);

-- ---------------------------------------------------------------- calculation: patch the LIVE function
do $patch$
declare
  def text;
  old_t constant text := 'lwf_ee := lr.employee_amount; lwf_er := lr.employer_amount;';
  new_t constant text := 'lwf_ee := case when lr.employee_pct is not null then round(least(gross * lr.employee_pct / 100, coalesce(lr.employee_cap, 1e12)), 2) else lr.employee_amount end; '
                      || 'lwf_er := case when lr.employer_pct is not null then round(least(gross * lr.employer_pct / 100, coalesce(lr.employer_cap, 1e12)), 2) else lr.employer_amount end;';
begin
  select pg_get_functiondef('hr._stat_calc(uuid, date, bigint, jsonb)'::regprocedure) into def;
  if position('lr.employee_pct' in def) > 0 then return; end if;                 -- already patched
  if position(old_t in def) = 0 then raise exception '_stat_calc: LWF line not found, cannot patch'; end if;
  execute replace(def, old_t, new_t);
end $patch$;

-- ---------------------------------------------------------------- the rules
-- (state, effective_from, frequency, collect_months, employee, employer, employee_pct, employer_pct, employee_cap, employer_cap, source)
insert into hr.lwf_rule (state, effective_from, frequency, collect_months, employee_amount, employer_amount, employee_pct, employer_pct, employee_cap, employer_cap, source) values
  -- Maharashtra: Maharashtra Labour Welfare Fund (Amendment) Act 2024 (gazette 18 Mar 2024), Rs 25 + Rs 75, Jun and Dec. Re-verified unchanged.
  -- Official Act text (indiacode / Gazette); amounts from Deloitte alert (secondary). Effective date kept as loaded earlier (1 Jan 2024); sources do not state a commencement date.
  ('Maharashtra', '2024-01-01', 'half_yearly', array[6, 12], 25, 75, null, null, null, null, 'Maharashtra LWF (Amendment) Act 2024; Rs 25/75; official Act, amounts secondary (Deloitte)'),
  -- West Bengal: WB LWF Act 1974 s.9. Labour Dept notice Labr/S7664112024 dated 19.11.2024 (official) raised employer Rs 15 -> Rs 30; Deloitte (secondary) gives notification of 2 Dec 2024.
  -- CONFLICT: WB LWF board dashboard still shows Rs 15; a trade circular says Rs 30 from 1 Jan 2024; the earlier migration loaded Rs 30 from 2015. Loaded Rs 15 from 2015 and Rs 30 from 2 Dec 2024.
  -- https://www.labour.wb.gov.in/sites/default/files/upload/notice/Labr-576641%20Dated-19-11-2024.pdf  (official)
  ('West Bengal', '2015-01-01', 'half_yearly', array[6, 12], 3, 15, null, null, null, null, 'WB LWF Act 1974; Rs 3/15; labour.wb.gov.in dashboard (official)'),
  ('West Bengal', '2024-12-02', 'half_yearly', array[6, 12], 3, 30, null, null, null, null, 'WB Labour Dept notice 19.11.2024 / Deloitte alert; Rs 3/30; official + secondary'),
  -- Karnataka: Karnataka LWF Act 1965; notification DPAL 60 Shasana 2024 dated 10 Jan 2025 (secondary: greytHR, ksandk, Akrivia): Rs 50 employee + Rs 100 employer (+ Rs 50 state), yearly, deducted from December wages.
  -- Karnataka LWF (Amendment) Act 2025 in force 7 Jan 2026 widens coverage to 10+ employees, rates not changed. CONFLICT: ClearTax/Zoho still show Rs 20/40 (stale). Effective date 1 Jan 2025 (applies first to Dec 2025).
  -- https://greythr.freshdesk.com/support/solutions/articles/1060000148594  (secondary); https://ksandk.com/newsletter/karnataka-labour-welfare-fund-amendment-act-2025/ (secondary)
  ('Karnataka', '2025-01-01', 'yearly', array[12], 50, 100, null, null, null, null, 'Karnataka LWF Act 1965, DPAL 60 Shasana 2024 (10 Jan 2025); Rs 50/100; secondary'),
  -- Tamil Nadu: TN LWF Act 1972; G.O. Ms. No. 161 dated 2 Dec 2022 (one source says 160): Rs 20 employee + Rs 40 employer, yearly, December.
  -- https://labour.tn.gov.in/tnlabour_welfarefund.php (official page); amounts also greytHR/simpliance (secondary).
  ('Tamil Nadu', '2022-12-02', 'yearly', array[12], 20, 40, null, null, null, null, 'TN LWF Act 1972, G.O. Ms 161 of 2 Dec 2022; Rs 20/40; official page + secondary'),
  -- Gujarat: Gujarat LWF Act 1953 s.6B: Rs 6 employee + Rs 12 employer per half-year (Jun, Dec). Effective date not stated by any source (2015-01-01 is a placeholder). CONFLICT: a monthly reading exists in one low-quality source; ignored.
  -- https://www.greythr.com/wiki/acts/gujarat-labour-welfare-fund-act ; https://cleartax.in/s/gujarat-labour-welfare-fund  (secondary; glwb.gujarat.gov.in not reachable)
  ('Gujarat', '2015-01-01', 'half_yearly', array[6, 12], 6, 12, null, null, null, null, 'Gujarat LWF Act 1953; Rs 6/12; secondary'),
  -- Madhya Pradesh: MP Shram Kalyan Nidhi Adhiniyam 1982. Rs 10 + Rs 30 per half-year (Jun, Dec) until notification F. LAB-8-0003-2025-Sec-1-XVI(LAB) dated 28 Jan 2026 (Rajpatra 30 Jan 2026): employer Rs 50, employee Rs 10.
  -- CONFLICT: dcpsol.com reads the notification as employee 30 -> 50 (looks like the per-establishment floors Rs 1,500 -> Rs 2,500 mixed up); calcguru.in says employee Rs 10 unchanged, employer Rs 30 -> Rs 50, floor 1,500 -> 2,500; the Board guideline page still showed Rs 30. Loaded calcguru reading. Verify on the Board portal.
  -- https://calcguru.in/?p=8414 ; https://www.dcpsol.com/madhya-pradesh-revises-labour-welfare-fund-contributions-january-2026-amendment  (secondary)
  ('Madhya Pradesh', '1990-01-01', 'half_yearly', array[6, 12], 10, 30, null, null, null, null, 'MP Shram Kalyan Nidhi Adhiniyam 1982; Rs 10/30; secondary (older rate)'),
  ('Madhya Pradesh', '2026-01-30', 'half_yearly', array[6, 12], 10, 50, null, null, null, null, 'MP notification LAB-8-0003-2025-Sec-1-XVI of 28 Jan 2026; Rs 10/50; secondary, verify'),
  -- Punjab: Punjab LWF Act 1965 s.9A as amended by Punjab Act 32 of 2014 (gazette 15 Dec 2014): Rs 5 employee + Rs 20 employer per MONTH (remitted half-yearly). Secondary (calcguru, simpliance); Act text on indiacode (official) carries older Rs 1/2.
  -- CONFLICT: Haryana labour dept highlights page quotes Rs 10/5; ignored (Haryana now has its own percentage regime).
  ('Punjab', '2014-12-15', 'monthly', array[1,2,3,4,5,6,7,8,9,10,11,12], 5, 20, null, null, null, null, 'Punjab LWF Act 1965 as amended by Act 32 of 2014; Rs 5/20 monthly; secondary'),
  -- Chandigarh: Punjab LWF Act (Amendment) 2014 extended to the UT (MHA notification, 2018 per one secondary source): Rs 5 + Rs 20 per month, remitted half-yearly. Effective 2018-04-01 is approximate.
  -- https://www.greythr.com/wiki/acts/chandigarh-labour-welfare-fund-rules ; https://calcguru.in/?p=8420  (secondary)
  ('Chandigarh', '2018-04-01', 'monthly', array[1,2,3,4,5,6,7,8,9,10,11,12], 5, 20, null, null, null, null, 'Punjab LWF Act 2014 extended to Chandigarh; Rs 5/20 monthly; secondary'),
  -- Haryana: Haryana LWF Act 1965 as amended: employee 0.2% of wages capped, employer twice that, monthly. Cap Rs 31 from 1 Jan 2023, Rs 34 from 1 Jan 2025 (March 2025 notification), Rs 35 from 1 Jan 2026
  -- (Haryana Labour Welfare Board HLWB/REV/2026/3436 dated 8 May 2026, gazette 11 May 2026, indexed to CPI each 1 Jan). Percentage applied to the month's gross (statute says wages; CA point). One payroll help page says Rs 35 applies from May 2026: ignored.
  -- https://www.scconline.com/blog/post/2026/05/11/haryana-labour-welfare-fund-contribution-revised-2026/ ; https://teamleaseregtech.com/updates/article/55716/ ; https://greythr.com/notifications/haryana-labour-welfare-fund-amendment  (secondary quoting the Board notification)
  ('Haryana', '2023-01-01', 'monthly', array[1,2,3,4,5,6,7,8,9,10,11,12], 0, 0, 0.2, 0.4, 31, 62, 'Haryana LWF Act 1965; 0.2% capped Rs 31, employer double; secondary'),
  ('Haryana', '2025-01-01', 'monthly', array[1,2,3,4,5,6,7,8,9,10,11,12], 0, 0, 0.2, 0.4, 34, 68, 'Haryana LWF Board notification March 2025; cap Rs 34/68; secondary'),
  ('Haryana', '2026-01-01', 'monthly', array[1,2,3,4,5,6,7,8,9,10,11,12], 0, 0, 0.2, 0.4, 35, 70, 'Haryana LWF Board HLWB/REV/2026/3436 of 8 May 2026; cap Rs 35/70; secondary quoting Board'),
  -- Delhi: Bombay LWF Act 1953 as extended to Delhi + Delhi LWF Rules 1997: Rs 0.75 employee + Rs 2.25 employer per half-year (Jun, Dec). Delhi Labour Welfare Board site (dlwb.delhi.gov.in) is the primary reference; amounts secondary (greytHR, calcguru, Zoho).
  -- CONFLICT: one taxguru page swaps the two; an ezhrm FAQ says monthly; the rest say half-yearly. Effective date unstated (placeholder).
  ('Delhi', '1997-01-01', 'half_yearly', array[6, 12], 0.75, 2.25, null, null, null, null, 'Delhi LWF Rules 1997 (Bombay LWF Act extended); Rs 0.75/2.25; secondary'),
  -- Andhra Pradesh: AP Labour Welfare Fund Act 1987; notification dated 8 Dec 2020 (TeamLease RegTech, secondary): Rs 30 employee + Rs 70 employer, yearly (31 Dec). CONFLICT: one source says half-yearly; yearly followed by most.
  ('Andhra Pradesh', '2020-12-08', 'yearly', array[12], 30, 70, null, null, null, null, 'AP LWF Act 1987, notification 8 Dec 2020; Rs 30/70 yearly; secondary'),
  -- Telangana: Telangana LWF Act 1987 s.10(1) (adapted AP Act): Rs 2 employee + Rs 5 employer, yearly (Dec). Rates in the Act text (indiankanoon, official text). CONFLICT: other aggregators list 10/20 half-yearly or 30/70; Act text says 2/5. Effective date placeholder.
  ('Telangana', '2015-01-01', 'yearly', array[12], 2, 5, null, null, null, null, 'Telangana LWF Act 1987 s.10; Rs 2/5 yearly; Act text + secondary'),
  -- Kerala: Kerala LWF Act 1975 (general): Rs 45 + Rs 45 per half-year (Jun, Dec), greytHR/factohr/deskera (secondary). Statute text (1994 amendment) shows Rs 4/8; later revised.
  -- CONFLICT / CA POINT: shops and commercial establishments pay Rs 50 + Rs 50 MONTHLY to the Kerala Shops and Commercial Establishments Workers Welfare Fund (greytHR notice: raised from Rs 20); IT/ITES Rs 100 + Rs 100 monthly (Keka, greytHR); Zoho still shows Rs 20/20 monthly. State-level rule cannot tell them apart; confirm per client.
  ('Kerala', '2015-01-01', 'half_yearly', array[6, 12], 45, 45, null, null, null, null, 'Kerala LWF Act 1975; Rs 45/45 half-yearly; secondary; shops/IT regimes differ'),
  -- Goa: Goa, Daman and Diu LWF Act 1986. OFFICIAL Goa Labour Welfare Board page (labour.goa.gov.in/about-welfare-board): Rs 10 employee + Rs 30 employer (+ Rs 20 govt) per half-year, returns 31 Jul / 31 Jan. Loaded the official figure.
  -- CONFLICT: Zoho/factohr show Rs 60 + Rs 180 per half-year; calcguru argues Rs 120 + Rs 360 yearly. Not loaded. Effective date placeholder.
  ('Goa', '2015-01-01', 'half_yearly', array[6, 12], 10, 30, null, null, null, null, 'Goa, Daman and Diu LWF Act 1986; Rs 10/30; official Board page; conflicts with secondary Rs 60/180'),
  -- Odisha: Odisha LWF Act 1996 / Rules 2015 r.6(1): Rs 20 employee + Rs 40 employer PER YEAR collected half-yearly (30 Jun, 31 Dec) = Rs 10 + Rs 20 each time (calcguru, taxguru, Odisha govt press note June 2025 as read by search; ClearTax, Zoho). One site says Rs 6/12; ignored.
  -- Loaded Rs 10 + Rs 20 per half-year. CONFLICT: factohr lists employer 40 per half-year; if that reading is right the annual figure is doubled. Effective 2015-01-01 (Rules 2015) approximate.
  ('Odisha', '2015-01-01', 'half_yearly', array[6, 12], 10, 20, null, null, null, null, 'Odisha LWF Rules 2015 r.6; Rs 20/40 yearly in two parts; official press note + secondary'),
  -- Chhattisgarh: Chhattisgarh Shram Kalyan Nidhi Adhiniyam 1982 (s.9): Rs 15 employee + Rs 45 employer per half-year (Jun, Dec), from 2012 (calcguru, setindiabiz, Zoho; secondary). Employer minimum Rs 1,500 per establishment (not modelled); one source says Rs 2,500 from 2026, unverified.
  ('Chhattisgarh', '2012-01-01', 'half_yearly', array[6, 12], 15, 45, null, null, null, null, 'Chhattisgarh Shram Kalyan Nidhi Adhiniyam 1982; Rs 15/45; secondary')
on conflict (state, effective_from) do update set
  frequency = excluded.frequency, collect_months = excluded.collect_months,
  employee_amount = excluded.employee_amount, employer_amount = excluded.employer_amount,
  employee_pct = excluded.employee_pct, employer_pct = excluded.employer_pct,
  employee_cap = excluded.employee_cap, employer_cap = excluded.employer_cap, source = excluded.source;

notify pgrst, 'reload schema';
