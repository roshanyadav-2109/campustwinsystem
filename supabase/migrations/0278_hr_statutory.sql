-- Eternity HR, phase 4: statutory work (PF/EPF, ESI, Professional Tax, Labour Welfare Fund,
-- income tax on salary, gratuity, bonus) and the upload-ready files.
--
-- Every rate, ceiling and slab is DATA with an effective date (hr.stat_rate, hr.pt_rule/hr.pt_slab,
-- hr.lwf_rule, hr.tax_*), never code, so they can be changed without a release.
--
-- The payroll core (phase 3) calls   hr.statutory_for_run(org, month, employee, lines)   for each person
-- in a run, and, when a run is approved, hr.stat_post(...) which keeps one row per person and month in
-- hr.stat_ledger. The ledger is what makes ESI contribution periods, Tamil Nadu half-yearly tax,
-- the yearly Professional Tax cap and TDS spreading possible, and every return and file reads it.
-- Nothing here depends on phase 3's tables.
--
-- SOURCES (checked 30 Nov 2026; secondary sources disagree in places, a chartered accountant should confirm):
--  * EPF wage ceiling Rs 25,000 from 17 Sep 2026: S.O. 5109(E) (Khaitan Ergo 22 Sep 2026; Fox Mandal; taxguru).
--    September 2026 is split by days: 1-16 Sep on Rs 15,000, 17-30 Sep on Rs 25,000 (taxguru worked examples,
--    which this file reproduces to the rupee). Central government's 1.16% EPS share stays on Rs 15,000
--    (G.S.R. 890(E)); it is not an employer cost, so it is not computed here.
--  * EPF: employee 12%, employer 12% = EPS 8.33% + EPF difference; EDLI 0.5%; EPF admin charge 0.5%
--    (minimum Rs 500 per establishment per month, applied on the challan, not per person).
--  * ECR 2.0 text file: 11 fields separated by #~# (UAN, name, gross, EPF wage, EPS wage, EDLI wage, EPF,
--    EPS, difference, NCP days, refund of advances); EPFO ECR file structure documents.
--  * ESI: employee 0.75%, employer 3.25%, wage limit Rs 21,000; contribution periods 1 Apr-30 Sep and
--    1 Oct-31 Mar; coverage is decided at the start of the period and holds to its end; each contribution
--    rounded up to the next rupee.
--  * Professional Tax: Tally, greytHR wiki, bankbazaar (Karnataka nil up to Rs 24,999, Rs 200 from Rs 25,000,
--    annual maximum Rs 2,400 as of July 2026), Maharashtra Rs 175/200 (Rs 300 in February), Tamil Nadu
--    half-yearly slabs (Greater Chennai schedule). States with no reliable slab are NOT loaded: payroll
--    then says so in a note and deducts nothing.
--  * Labour Welfare Fund: Maharashtra Rs 25 / Rs 75 half-yearly (Deloitte tax alert 2024), West Bengal
--    Rs 3 / Rs 30 half-yearly (Deloitte tax alert). Karnataka and Tamil Nadu sources conflict, so not loaded.
--  * Income tax FY 2026-27 (unchanged from FY 2025-26): new regime nil to Rs 4 lakh, 5/10/15/20/25% in
--    Rs 4 lakh steps, 30% above Rs 24 lakh, rebate to Rs 12 lakh with marginal relief, standard deduction
--    Rs 75,000; old regime 2.5/5/10 lakh slabs, rebate Rs 12,500 to Rs 5 lakh, standard deduction Rs 50,000;
--    surcharge 10/15/25% (old regime also 37% above Rs 5 crore), cess 4%; income and tax rounded to Rs 10
--    (ClearTax, Business Today per the Eternity HR plan). Forms: 138 (replaces 24Q), 130 (replaces 16),
--    124 (replaces 12BB) under the Income-tax Act 2025.
--  * Gratuity: 15/26 x last wages x years, more than six months rounds up, five years (one year for
--    fixed-term staff under the Social Security Code), cap Rs 20 lakh (a setting).
--  * Bonus (Code on Wages): eligible up to Rs 21,000 a month, calculated on Rs 7,000 or the minimum wage,
--    whichever is higher, 8.33% to 20%.
--
-- Idempotent. Applies without phase 3.

begin;

-- ============================================================ reference data (global, effective-dated)
create table if not exists hr.stat_rate (
  code           text not null check (char_length(code) between 1 and 60),
  effective_from date not null,
  value          numeric not null,
  source         text,
  primary key (code, effective_from)
);

create or replace function hr.rate(p_code text, p_on date) returns numeric
language sql stable set search_path = '' as $$
  select r.value from hr.stat_rate r where r.code = p_code and r.effective_from <= p_on order by r.effective_from desc limit 1
$$;

create table if not exists hr.pt_rule (
  id             bigint generated always as identity primary key,
  state          text not null,
  effective_from date not null,
  levies         boolean not null default true,                -- false: the state has no Professional Tax
  frequency      text not null default 'monthly' check (frequency in ('monthly', 'half_yearly')),
  special_month  smallint check (special_month is null or special_month between 1 and 12),
  collect_months smallint[],                                  -- half-yearly: months in which it is deducted
  annual_cap     numeric not null default 2500,
  source         text,
  unique (state, effective_from)
);

create table if not exists hr.pt_slab (
  id             bigint generated always as identity primary key,
  rule_id        bigint not null references hr.pt_rule(id) on delete cascade,
  gender         text not null default 'any' check (gender in ('any', 'male', 'female')),
  wage_from      numeric not null,                              -- inclusive; monthly wage, or half-year wage when half-yearly
  wage_below     numeric,                                       -- exclusive; null = no upper limit
  amount         numeric not null check (amount >= 0),
  special_amount numeric check (special_amount is null or special_amount >= 0)   -- amount in the rule's special month
);
create index if not exists pt_slab_rule on hr.pt_slab (rule_id, gender, wage_from);

create table if not exists hr.lwf_rule (
  id              bigint generated always as identity primary key,
  state           text not null,
  effective_from  date not null,
  frequency       text not null default 'half_yearly' check (frequency in ('monthly', 'half_yearly', 'yearly')),
  collect_months  smallint[] not null,
  employee_amount numeric not null check (employee_amount >= 0),
  employer_amount numeric not null check (employer_amount >= 0),
  source          text,
  unique (state, effective_from)
);

create table if not exists hr.tax_slab (
  regime         text not null check (regime in ('new', 'old')),
  effective_from date not null,                                  -- first day of the financial year it starts for
  from_amount    numeric not null,
  to_amount      numeric,                                        -- null = no upper limit
  rate_pct       numeric not null,
  primary key (regime, effective_from, from_amount)
);

create table if not exists hr.tax_param (
  regime          text not null check (regime in ('new', 'old')),
  effective_from  date not null,
  std_deduction   numeric not null,
  rebate_limit    numeric not null,                              -- income up to this: rebate
  rebate_max      numeric not null,
  marginal_relief boolean not null default false,
  primary key (regime, effective_from)
);

create table if not exists hr.tax_surcharge (
  regime         text not null check (regime in ('new', 'old')),
  effective_from date not null,
  from_amount    numeric not null,
  rate_pct       numeric not null,
  primary key (regime, effective_from, from_amount)
);

-- What a person may declare. regime 'both' = allowed in the new regime too.
create table if not exists hr.tax_section (
  code           text not null,
  effective_from date not null,
  label          text not null,
  regime         text not null check (regime in ('old', 'both')),
  kind           text not null default 'deduction' check (kind in ('deduction', 'rent')),
  cap            numeric,
  sort           smallint not null default 0,
  primary key (code, effective_from)
);

do $r$
declare t text;
begin
  foreach t in array array['stat_rate', 'pt_rule', 'pt_slab', 'lwf_rule', 'tax_slab', 'tax_param', 'tax_surcharge', 'tax_section'] loop
    execute format('alter table hr.%I enable row level security', t);
    execute format('drop policy if exists ref_read on hr.%I', t);
    execute format('create policy ref_read on hr.%I for select to authenticated using (true)', t);
    execute format('drop policy if exists ref_write on hr.%I', t);
    execute format('create policy ref_write on hr.%I for all to authenticated using (hr.is_platform_owner()) with check (hr.is_platform_owner())', t);
    execute format('revoke all on hr.%I from anon, authenticated', t);
    execute format('grant select on hr.%I to authenticated', t);
    execute format('grant select, insert, update, delete on hr.%I to service_role', t);
  end loop;
end $r$;

-- ---------------------------------------------------------------- seed: general rates
insert into hr.stat_rate (code, effective_from, value, source) values
  ('pf_employee_pct',     '2014-09-01', 12,     'EPF Scheme 1952'),
  ('pf_employer_pct',     '2014-09-01', 12,     'EPF Scheme 1952'),
  ('eps_pct',             '2014-09-01', 8.33,   'EPS 1995'),
  ('pf_wage_ceiling',     '2014-09-01', 15000,  'EPF ceiling before 2026'),
  ('pf_wage_ceiling',     '2026-09-17', 25000,  'S.O. 5109(E) of 17 Sep 2026'),
  ('eps_wage_ceiling',    '2014-09-01', 15000,  'EPS ceiling before 2026'),
  ('eps_wage_ceiling',    '2026-09-17', 25000,  'S.O. 5109(E) of 17 Sep 2026 (taxguru worked examples: EPS Rs 2,083 at the ceiling)'),
  ('edli_wage_ceiling',   '2014-09-01', 15000,  'EDLI ceiling before 2026'),
  ('edli_wage_ceiling',   '2026-09-17', 25000,  'S.O. 5109(E): EDLI Rs 125 at the ceiling'),
  ('edli_pct',            '2014-09-01', 0.5,    'EDLI Scheme 1976'),
  ('pf_admin_pct',        '2014-09-01', 0.5,    'EPF admin charge; minimum Rs 500 per establishment is applied on the challan'),
  ('edli_admin_pct',      '2014-09-01', 0,      'EDLI admin charge nil'),
  ('eps_age_limit',       '2014-09-01', 58,     'EPS contribution stops at age 58'),
  ('esi_employee_pct',    '2019-07-01', 0.75,   'ESI Act, reduced rates from 1 Jul 2019'),
  ('esi_employer_pct',    '2019-07-01', 3.25,   'ESI Act, reduced rates from 1 Jul 2019'),
  ('esi_wage_limit',      '2017-01-01', 21000,  'ESI coverage ceiling'),
  ('tax_cess_pct',        '2018-04-01', 4,      'Health and education cess'),
  ('tax_round_to',        '2018-04-01', 10,     'Sections 288A and 288B: income and tax rounded to the nearest Rs 10 (0 or 1 turns rounding off)'),
  ('gratuity_days',       '1972-01-01', 15,     'Payment of Gratuity Act / Code on Social Security'),
  ('gratuity_divisor',    '1972-01-01', 26,     'Working days in a month'),
  ('gratuity_min_years',  '1972-01-01', 5,      'Continuous service'),
  ('gratuity_fixed_term_min_years', '2025-11-21', 1, 'Code on Social Security: fixed-term staff after one year, pro rata'),
  ('gratuity_cap',        '2018-03-29', 2000000, 'Payment of Gratuity (Amendment) Act 2018; the Code may change it: edit here'),
  ('gratuity_round_months','1972-01-01', 6,     'More than six months of the last year counts as a full year'),
  ('bonus_eligibility_wage','2015-04-01', 21000, 'Code on Wages: eligible up to Rs 21,000 a month'),
  ('bonus_calc_ceiling',  '2015-04-01', 7000,   'Bonus is calculated on Rs 7,000 or the minimum wage, whichever is higher'),
  ('bonus_min_pct',       '1965-01-01', 8.33,   'Minimum bonus'),
  ('bonus_max_pct',       '1965-01-01', 20,     'Maximum bonus'),
  ('bonus_min_days',      '1965-01-01', 30,     'Days worked in the year to be eligible')
on conflict do nothing;

-- ---------------------------------------------------------------- seed: income tax
insert into hr.tax_slab (regime, effective_from, from_amount, to_amount, rate_pct) values
  ('new', '2025-04-01',       0,  400000,  0),
  ('new', '2025-04-01',  400000,  800000,  5),
  ('new', '2025-04-01',  800000, 1200000, 10),
  ('new', '2025-04-01', 1200000, 1600000, 15),
  ('new', '2025-04-01', 1600000, 2000000, 20),
  ('new', '2025-04-01', 2000000, 2400000, 25),
  ('new', '2025-04-01', 2400000,    null, 30),
  ('old', '2018-04-01',       0,  250000,  0),
  ('old', '2018-04-01',  250000,  500000,  5),
  ('old', '2018-04-01',  500000, 1000000, 20),
  ('old', '2018-04-01', 1000000,    null, 30)
on conflict do nothing;
insert into hr.tax_param (regime, effective_from, std_deduction, rebate_limit, rebate_max, marginal_relief) values
  ('new', '2025-04-01', 75000, 1200000, 60000, true),
  ('old', '2018-04-01', 50000,  500000, 12500, false)
on conflict do nothing;
insert into hr.tax_surcharge (regime, effective_from, from_amount, rate_pct) values
  ('new', '2025-04-01',  5000000, 10), ('new', '2025-04-01', 10000000, 15), ('new', '2025-04-01', 20000000, 25),
  ('old', '2018-04-01',  5000000, 10), ('old', '2018-04-01', 10000000, 15), ('old', '2018-04-01', 20000000, 25),
  ('old', '2018-04-01', 50000000, 37)
on conflict do nothing;
-- Section names follow the Income-tax Act 1961 numbers people still know; the 2025 Act renumbers them.
insert into hr.tax_section (code, effective_from, label, regime, kind, cap, sort) values
  ('sec_80c',             '2018-04-01', 'Savings and investments (old 80C: life insurance, ELSS, PPF, tuition fees, home loan principal)', 'old', 'deduction', 150000, 10),
  ('sec_80ccd1b',         '2018-04-01', 'Your own pension (NPS) contribution, additional',           'old',  'deduction',  50000, 20),
  ('sec_80ccd2',          '2018-04-01', 'Employer pension (NPS) contribution',                       'both', 'deduction',   null, 30),
  ('sec_80d_self',        '2018-04-01', 'Health insurance: self, spouse and children',               'old',  'deduction',  25000, 40),
  ('sec_80d_self_senior', '2018-04-01', 'Health insurance: self, spouse and children (senior citizen)', 'old', 'deduction', 50000, 41),
  ('sec_80d_parents',     '2018-04-01', 'Health insurance: parents',                                 'old',  'deduction',  25000, 50),
  ('sec_80d_parents_senior','2018-04-01','Health insurance: parents (senior citizens)',              'old',  'deduction',  50000, 51),
  ('hp_interest',         '2018-04-01', 'Home loan interest on a self-occupied house',               'old',  'deduction', 200000, 60),
  ('sec_80e',             '2018-04-01', 'Interest on education loan',                                'old',  'deduction',   null, 70),
  ('sec_80tta',           '2018-04-01', 'Savings account interest',                                  'old',  'deduction',  10000, 80),
  ('other_old',           '2018-04-01', 'Other deduction allowed in the old regime (name it)',       'old',  'deduction',   null, 90),
  ('hra_rent',            '2018-04-01', 'Rent paid in the year (for house rent allowance)',          'old',  'rent',        null, 5)
on conflict do nothing;

-- ---------------------------------------------------------------- seed: Professional Tax
-- Only states with a slab we could cite. The others have NO rule: payroll notes it and deducts nothing.
do $pt$
declare r bigint;
begin
  if exists (select 1 from hr.pt_rule where state = 'Maharashtra') then return; end if;
  -- Maharashtra: Rs 175 from Rs 7,501, Rs 200 from Rs 10,001, Rs 300 in February (total Rs 2,500); women nil up to Rs 25,000.
  insert into hr.pt_rule (state, effective_from, special_month, annual_cap, source)
    values ('Maharashtra', '2024-04-01', 2, 2500, 'Maharashtra State Tax on Professions Act; Tally, bankbazaar') returning id into r;
  insert into hr.pt_slab (rule_id, gender, wage_from, wage_below, amount, special_amount) values
    (r, 'any',    0,  7501, 0, 0), (r, 'any',  7501, 10001, 175, 175), (r, 'any', 10001, null, 200, 300),
    (r, 'female', 0, 25001, 0, 0), (r, 'female', 25001, null, 200, 300);
  -- Karnataka: nil up to Rs 24,999, Rs 200 a month from Rs 25,000, Rs 2,400 a year (bankbazaar, as of July 2026).
  insert into hr.pt_rule (state, effective_from, annual_cap, source)
    values ('Karnataka', '2025-04-01', 2400, 'Karnataka Tax on Professions Act; bankbazaar as of July 2026') returning id into r;
  insert into hr.pt_slab (rule_id, wage_from, wage_below, amount) values (r, 0, 25000, 0), (r, 25000, null, 200);
  -- West Bengal.
  insert into hr.pt_rule (state, effective_from, annual_cap, source)
    values ('West Bengal', '2013-04-01', 2500, 'West Bengal State Tax on Professions Act; greytHR, Tally') returning id into r;
  insert into hr.pt_slab (rule_id, wage_from, wage_below, amount) values
    (r, 0, 10001, 0), (r, 10001, 15001, 110), (r, 15001, 25001, 130), (r, 25001, 40001, 150), (r, 40001, null, 200);
  -- Tamil Nadu: half-yearly, slabs on the half-year's wages, deducted in September and March (Greater Chennai schedule).
  insert into hr.pt_rule (state, effective_from, frequency, collect_months, annual_cap, source)
    values ('Tamil Nadu', '2024-04-01', 'half_yearly', array[9, 3], 2500, 'Tamil Nadu Municipal Laws; half-yearly schedule as in Tally/CA sources') returning id into r;
  insert into hr.pt_slab (rule_id, wage_from, wage_below, amount) values
    (r, 0, 21001, 0), (r, 21001, 30001, 135), (r, 30001, 45001, 315), (r, 45001, 60001, 690), (r, 60001, 75001, 1025), (r, 75001, null, 1250);
  -- Andhra Pradesh and Telangana.
  insert into hr.pt_rule (state, effective_from, annual_cap, source)
    values ('Andhra Pradesh', '2013-04-01', 2400, 'AP Tax on Professions Act; factoHR, Tally') returning id into r;
  insert into hr.pt_slab (rule_id, wage_from, wage_below, amount) values (r, 0, 15001, 0), (r, 15001, 20001, 150), (r, 20001, null, 200);
  insert into hr.pt_rule (state, effective_from, annual_cap, source)
    values ('Telangana', '2014-06-02', 2400, 'Telangana Tax on Professions Act; Tally') returning id into r;
  insert into hr.pt_slab (rule_id, wage_from, wage_below, amount) values (r, 0, 15001, 0), (r, 15001, 20001, 150), (r, 20001, null, 200);
  -- Gujarat.
  insert into hr.pt_rule (state, effective_from, annual_cap, source)
    values ('Gujarat', '2013-04-01', 2400, 'Gujarat State Tax on Professions Act; Tally') returning id into r;
  insert into hr.pt_slab (rule_id, wage_from, wage_below, amount) values (r, 0, 6000, 0), (r, 6000, 9000, 80), (r, 9000, 12000, 150), (r, 12000, null, 200);
  -- States and territories with no Professional Tax (greytHR wiki list).
  insert into hr.pt_rule (state, effective_from, levies, source)
    select s, '1990-01-01', false, 'greytHR wiki: Professional Tax not applicable'
    from unnest(array['Andaman and Nicobar Islands', 'Chandigarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Haryana',
                      'Himachal Pradesh', 'Ladakh', 'Lakshadweep', 'Rajasthan', 'Uttarakhand', 'Uttar Pradesh']) s;
end $pt$;

insert into hr.lwf_rule (state, effective_from, frequency, collect_months, employee_amount, employer_amount, source) values
  ('Maharashtra', '2024-01-01', 'half_yearly', array[6, 12], 25, 75, 'Deloitte tax alert on the 2024 enhancement'),
  ('West Bengal', '2015-01-01', 'half_yearly', array[6, 12], 3, 30, 'Deloitte tax alert (employer share raised to Rs 30)')
on conflict do nothing;

-- ============================================================ per-organisation settings
create table if not exists hr.stat_setting (
  org_id              uuid primary key references core.organisation(id) on delete cascade,
  legal_name          text check (legal_name is null or char_length(legal_name) <= 200),
  address             text check (address is null or char_length(address) <= 400),
  tan                 text check (tan is null or tan ~ '^[A-Z]{4}[0-9]{5}[A-Z]$'),
  employer_pan        text check (employer_pan is null or employer_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  pf_code             text check (pf_code is null or char_length(pf_code) between 5 and 30),
  esi_code            text check (esi_code is null or esi_code ~ '^[0-9]{17}$'),
  signatory_name      text check (signatory_name is null or char_length(signatory_name) <= 120),
  signatory_title     text check (signatory_title is null or char_length(signatory_title) <= 120),
  apply_wage_rule     boolean not null default true,              -- labour codes: excluded pay above 50% counts as wages
  oneoff_codes        text[] not null default array['BONUS', 'ARREARS', 'ENCASH', 'ONEOFF', 'INCENTIVE'],  -- not repeated in the tax projection
  bonus_min_wage      numeric check (bonus_min_wage is null or bonus_min_wage >= 0),
  bonus_min_wage_note text check (bonus_min_wage_note is null or char_length(bonus_min_wage_note) <= 300),
  updated_at          timestamptz not null default now()
);

create table if not exists hr.stat_registration (
  id      bigint generated always as identity primary key,
  org_id  uuid not null references core.organisation(id) on delete cascade,
  kind    text not null check (kind in ('pt', 'lwf')),
  state   text not null,
  number  text not null check (char_length(btrim(number)) between 1 and 40),
  unique (org_id, kind, state)
);

-- Per-person statutory options.
create table if not exists hr.employee_stat (
  org_id        uuid not null references core.organisation(id) on delete cascade,
  employee_id   bigint not null,
  pf_wage_mode  text not null default 'ceiling' check (pf_wage_mode in ('ceiling', 'actual')),  -- contribute on the ceiling or on full wages
  vpf_pct       numeric not null default 0 check (vpf_pct between 0 and 100),                  -- voluntary PF, % of wages, employee only
  eps_member    boolean not null default true,                                                  -- false: joined above the ceiling, whole 12% to EPF
  lwf_applicable boolean not null default true,
  fixed_term    boolean not null default false,
  fixed_term_end date,
  updated_at    timestamptz not null default now(),
  primary key (org_id, employee_id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);

-- Income-tax declaration (Form 124 data) and proofs, one per person and financial year.
create table if not exists hr.tax_declaration (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  employee_id bigint not null,
  fy_start    date not null check (extract(month from fy_start) = 4 and extract(day from fy_start) = 1),
  regime      text not null default 'new' check (regime in ('new', 'old')),
  metro       boolean not null default false,                   -- house rent allowance: 50% of basic in a metro, else 40%
  stage       text not null default 'declared' check (stage in ('declared', 'proved')),   -- proved: only verified amounts count
  prev_income numeric not null default 0 check (prev_income >= 0),   -- salary earlier in the year (earlier employer, or before Eternity)
  prev_tds    numeric not null default 0 check (prev_tds >= 0),
  updated_at  timestamptz not null default now(),
  unique (org_id, employee_id, fy_start),
  unique (org_id, id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);

create table if not exists hr.tax_decl_item (
  id              bigint generated always as identity primary key,
  org_id          uuid not null,
  declaration_id  bigint not null,
  employee_id     bigint not null,
  code            text not null,
  description     text check (description is null or char_length(description) <= 200),
  declared_amount numeric not null default 0 check (declared_amount >= 0),
  proof_key       text check (proof_key is null or char_length(proof_key) <= 300),     -- file in private storage
  verified_amount numeric check (verified_amount is null or verified_amount >= 0),
  status          text not null default 'declared' check (status in ('declared', 'verified', 'rejected')),
  note            text check (note is null or char_length(note) <= 300),
  unique (declaration_id, code),
  foreign key (org_id, declaration_id) references hr.tax_declaration (org_id, id) on delete cascade
);

-- One row per person and month: what was worked out. Written only by hr.stat_post.
create table if not exists hr.stat_ledger (
  org_id      uuid not null references core.organisation(id) on delete cascade,
  employee_id bigint not null,
  month       date not null check (extract(day from month) = 1),
  state       text,
  gross       numeric not null default 0,
  code_wage   numeric not null default 0,       -- pay counted as wages (basic + DA, with the 50% rule)
  basic_amt   numeric not null default 0,
  hra_amt     numeric not null default 0,
  pf_wage     numeric not null default 0,
  eps_wage    numeric not null default 0,
  edli_wage   numeric not null default 0,
  esi_wage    numeric not null default 0,
  taxable     numeric not null default 0,
  pf_ee       numeric not null default 0,
  vpf         numeric not null default 0,
  eps_er      numeric not null default 0,
  epf_er      numeric not null default 0,
  edli_er     numeric not null default 0,
  pf_admin    numeric not null default 0,
  esi_ee      numeric not null default 0,
  esi_er      numeric not null default 0,
  esi_covered boolean,                           -- null: ESI does not apply to this person
  pt          numeric not null default 0,
  lwf_ee      numeric not null default 0,
  lwf_er      numeric not null default 0,
  tds         numeric not null default 0,
  paid_days   numeric,
  ncp_days    numeric,
  posted_at   timestamptz not null default now(),
  posted_by   uuid,
  primary key (org_id, employee_id, month),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create index if not exists stat_ledger_month on hr.stat_ledger (org_id, month);

-- Who may read: payroll, HR head, accounts, and the person themself. Changes go only through functions.
do $r$
declare t text;
begin
  alter table hr.stat_setting enable row level security;
  alter table hr.stat_registration enable row level security;
  alter table hr.employee_stat enable row level security;
  alter table hr.tax_declaration enable row level security;
  alter table hr.tax_decl_item enable row level security;
  alter table hr.stat_ledger enable row level security;
  drop policy if exists stat_setting_read on hr.stat_setting;
  create policy stat_setting_read on hr.stat_setting for select to authenticated
    using (hr.is_admin(org_id) or hr.has_role(org_id, 'payroll') or hr.has_role(org_id, 'accounts'));
  drop policy if exists stat_reg_read on hr.stat_registration;
  create policy stat_reg_read on hr.stat_registration for select to authenticated
    using (hr.is_admin(org_id) or hr.has_role(org_id, 'payroll') or hr.has_role(org_id, 'accounts'));
  drop policy if exists employee_stat_read on hr.employee_stat;
  create policy employee_stat_read on hr.employee_stat for select to authenticated using (hr.can_see_pay(org_id, employee_id));
  drop policy if exists tax_decl_read on hr.tax_declaration;
  create policy tax_decl_read on hr.tax_declaration for select to authenticated using (hr.can_see_pay(org_id, employee_id));
  drop policy if exists tax_item_read on hr.tax_decl_item;
  create policy tax_item_read on hr.tax_decl_item for select to authenticated using (hr.can_see_pay(org_id, employee_id));
  drop policy if exists stat_ledger_read on hr.stat_ledger;
  create policy stat_ledger_read on hr.stat_ledger for select to authenticated using (hr.can_see_pay(org_id, employee_id));
  foreach t in array array['stat_setting', 'stat_registration', 'employee_stat', 'tax_declaration', 'tax_decl_item', 'stat_ledger'] loop
    execute format('revoke all on hr.%I from anon, authenticated', t);
    execute format('grant select on hr.%I to authenticated', t);
    execute format('grant select, insert, update, delete on hr.%I to service_role', t);
  end loop;
end $r$;

do $w$
declare t text;
begin
  foreach t in array array['stat_setting', 'stat_registration', 'employee_stat', 'tax_declaration', 'tax_decl_item', 'stat_ledger'] loop
    if to_regprocedure('hr.attach_write_guard(regclass)') is not null then perform hr.attach_write_guard(format('hr.%I', t)::regclass); end if;
  end loop;
  if to_regprocedure('hr.attach_audit(regclass)') is not null then
    perform hr.attach_audit('hr.stat_setting'), hr.attach_audit('hr.employee_stat'), hr.attach_audit('hr.tax_declaration');
  end if;
end $w$;

-- ============================================================ helpers
-- May run statutory work and open statutory files: payroll, HR head, accounts (or the system itself).
create or replace function hr._stat_ok(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is null or hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'accounts')
$$;
-- May change statutory settings and post runs: payroll and HR head.
create or replace function hr._stat_write_ok(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is null or hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head')
$$;

-- A wage capped by a ceiling that may change inside the month: each day takes the ceiling in force that day
-- (September 2026: 16 days at Rs 15,000, 14 days at Rs 25,000).
create or replace function hr._capped(p_code text, p_wage numeric, p_month date) returns numeric
language plpgsql stable set search_path = '' as $$
declare m1 date := date_trunc('month', p_month)::date; m2 date := (date_trunc('month', p_month) + interval '1 month')::date;
        c1 numeric; c2 numeric; d date;
begin
  c1 := hr.rate(p_code, m1); c2 := hr.rate(p_code, m2 - 1);
  if c1 is null and c2 is null then return p_wage; end if;
  if c1 is null then c1 := c2; end if;
  if c1 = c2 then return least(p_wage, c1); end if;
  select min(r.effective_from) into d from hr.stat_rate r where r.code = p_code and r.effective_from > m1 and r.effective_from <= m2 - 1;
  return least(p_wage, c1) * (d - m1) / (m2 - m1) + least(p_wage, c2) * (m2 - d) / (m2 - m1);
end $$;

-- ============================================================ income tax
create or replace function hr._slab_tax(p_fy date, p_regime text, p_income numeric) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(sum((least(p_income, coalesce(s.to_amount, p_income)) - s.from_amount) * s.rate_pct / 100), 0)
  from hr.tax_slab s
  where s.regime = p_regime and p_income > s.from_amount
    and s.effective_from = (select max(x.effective_from) from hr.tax_slab x where x.regime = p_regime and x.effective_from <= p_fy)
$$;

-- Slab tax less rebate (with marginal relief where the year allows it), before surcharge and cess.
create or replace function hr._tax_core(p_fy date, p_regime text, p_income numeric) returns numeric
language plpgsql stable set search_path = '' as $$
declare prm hr.tax_param; base numeric;
begin
  select * into prm from hr.tax_param where regime = p_regime and effective_from <= p_fy order by effective_from desc limit 1;
  if not found then raise exception 'No tax rules for the % regime', p_regime; end if;
  base := hr._slab_tax(p_fy, p_regime, p_income);
  if p_income <= prm.rebate_limit then return greatest(base - prm.rebate_max, 0); end if;
  if prm.marginal_relief then return least(base, p_income - prm.rebate_limit); end if;
  return base;
end $$;

-- Yearly tax on an income: slabs, rebate, surcharge with marginal relief, cess, rounded as the Act says.
create or replace function hr.income_tax(p_fy date, p_regime text, p_income numeric) returns numeric
language plpgsql stable set search_path = '' as $$
declare rd numeric := coalesce(hr.rate('tax_round_to', p_fy), 0); inc numeric := greatest(coalesce(p_income, 0), 0);
        tax numeric; total numeric; sc record; rp numeric := 0; t_at numeric; cess numeric := coalesce(hr.rate('tax_cess_pct', p_fy), 0);
        v_eff date;
begin
  if rd > 1 then inc := round(inc / rd) * rd; end if;
  tax := hr._tax_core(p_fy, p_regime, inc);
  total := tax;
  select max(effective_from) into v_eff from hr.tax_surcharge where regime = p_regime and effective_from <= p_fy;
  select from_amount, rate_pct into sc from hr.tax_surcharge
   where regime = p_regime and effective_from = v_eff and from_amount < inc order by from_amount desc limit 1;
  if found then
    select coalesce(max(rate_pct) filter (where from_amount < sc.from_amount), 0) into rp
      from hr.tax_surcharge where regime = p_regime and effective_from = v_eff;
    total := tax * (1 + sc.rate_pct / 100);
    t_at := hr._tax_core(p_fy, p_regime, sc.from_amount) * (1 + rp / 100);
    if total > t_at + (inc - sc.from_amount) then total := t_at + (inc - sc.from_amount); end if;
  end if;
  total := total * (1 + cess / 100);
  if rd > 1 then total := round(total / rd) * rd; end if;
  return total;
end $$;

-- Deductions for a year: standard deduction, then (old regime) house rent allowance exemption, savings under
-- the 80C cap including the person's own PF, the other declared items, Professional Tax paid; (new regime)
-- only items marked 'both' (employer pension contribution).
create or replace function hr._tax_deductions(p_org uuid, p_employee bigint, p_fy date, p_regime text,
                                              p_pf numeric, p_pt numeric, p_basic numeric, p_hra numeric) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare prm hr.tax_param; d hr.tax_declaration; it record; std numeric; d80c numeric := 0; other numeric := 0; hra numeric := 0;
        rent numeric := 0; cap80c numeric; total numeric; lines jsonb := '[]'::jsonb;
begin
  select * into prm from hr.tax_param where regime = p_regime and effective_from <= p_fy order by effective_from desc limit 1;
  std := prm.std_deduction;
  select * into d from hr.tax_declaration where org_id = p_org and employee_id = p_employee and fy_start = p_fy;
  if found then
    for it in
      select i.code, case when d.stage = 'proved' then coalesce(i.verified_amount, 0) else i.declared_amount end as amt, s.cap, s.regime as sreg, s.kind
      from hr.tax_decl_item i
      join lateral (select * from hr.tax_section x where x.code = i.code and x.effective_from <= p_fy order by x.effective_from desc limit 1) s on true
      where i.declaration_id = d.id and i.status <> 'rejected'
    loop
      if it.kind = 'rent' then rent := it.amt;
      elsif p_regime = 'old' or it.sreg = 'both' then
        if it.code = 'sec_80c' then d80c := d80c + it.amt;
        else
          other := other + least(it.amt, coalesce(it.cap, it.amt));
          lines := lines || jsonb_build_object('code', it.code, 'amount', least(it.amt, coalesce(it.cap, it.amt)));
        end if;
      end if;
    end loop;
  end if;
  if p_regime = 'old' then
    select cap into cap80c from hr.tax_section where code = 'sec_80c' and effective_from <= p_fy order by effective_from desc limit 1;
    d80c := least(d80c + coalesce(p_pf, 0), coalesce(cap80c, d80c + coalesce(p_pf, 0)));
    if rent > 0 and coalesce(p_hra, 0) > 0 then
      hra := greatest(0, least(p_hra, rent - 0.1 * coalesce(p_basic, 0), coalesce(p_basic, 0) * case when d.metro then 0.5 else 0.4 end));
    end if;
    total := std + hra + d80c + other + coalesce(p_pt, 0);
  else
    d80c := 0;
    total := std + other;
  end if;
  return jsonb_build_object('std', std, 'hra_exempt', hra, 'd80c', d80c, 'other', other, 'pt', case when p_regime = 'old' then coalesce(p_pt, 0) else 0 end,
                            'total', total, 'items', lines);
end $$;

-- ============================================================ the monthly calculation
-- Works out every statutory amount for one person and month from the pay lines. Reads the person's flags and
-- options, the rate tables and the ledger of earlier months; writes nothing.
create or replace function hr._stat_calc(p_org uuid, p_month date, p_employee bigint, p_lines jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare
  m1 date := date_trunc('month', p_month)::date;
  m_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  e record; es hr.employee_stat; ss hr.stat_setting; dd hr.tax_declaration;
  v_oneoff text[]; v_rule boolean;
  gross numeric; w_pf numeric; w_esi numeric; basic_c numeric; hra_c numeric; tax_reg numeric; tax_one numeric;
  lns jsonb := '[]'::jsonb; notes text[] := '{}'; led jsonb := '{}'::jsonb; taxj jsonb := null;
  -- PF
  epf_wage numeric := 0; eps_wage numeric := 0; edli_wage numeric := 0; pf_ee numeric := 0; vpf numeric := 0; eps_amt numeric := 0; epf_er numeric := 0;
  edli numeric := 0; adm numeric := 0; er_total numeric; eps_ok boolean;
  -- ESI
  esi_ee numeric := 0; esi_er numeric := 0; esi_cov boolean; lim numeric; ps date; prev_cov boolean;
  -- PT, LWF
  pt numeric := 0; lwf_ee numeric := 0; lwf_er numeric := 0; ptr hr.pt_rule; lr hr.lwf_rule; gkey text; wage numeric; amt numeric; spec numeric;
  hs date; hn int; hsum numeric; cap numeric;
  -- tax
  fy date; fy_end date; m_left int; y record; reg text; t_proj numeric; ded jsonb; inc numeric; ann_tax numeric; tds numeric := 0; rd numeric;
  ann_pf numeric; ann_pt numeric; ann_basic numeric; ann_hra numeric; remaining numeric;
begin
  if auth.uid() is not null and not hr.can_see_pay(p_org, p_employee) then raise exception 'You cannot see salary figures'; end if;
  select x.*, coalesce(l.state, st.default_state) as pstate into e
    from hr.employee x left join hr.location l on l.org_id = x.org_id and l.id = x.location_id
    left join hr.settings st on st.org_id = x.org_id
   where x.org_id = p_org and x.id = p_employee;
  if not found then raise exception 'Employee not found'; end if;
  select * into es from hr.employee_stat where org_id = p_org and employee_id = p_employee;
  select * into ss from hr.stat_setting where org_id = p_org;
  v_oneoff := coalesce(ss.oneoff_codes, array['BONUS', 'ARREARS', 'ENCASH', 'ONEOFF', 'INCENTIVE']);
  v_rule := coalesce(ss.apply_wage_rule, true);

  select coalesce(sum(x.amount) filter (where x.kind = 'earning'), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.pf_wage, false)), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.esi_wage, false)), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and x.code in ('BASIC', 'DA')), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and x.code = 'HRA'), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.taxable, false) and x.code <> all (v_oneoff)), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.taxable, false) and x.code = any (v_oneoff)), 0)
    into gross, w_pf, w_esi, basic_c, hra_c, tax_reg, tax_one
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb))
         as x(code text, kind text, amount numeric, pf_wage boolean, esi_wage boolean, taxable boolean);

  -- Labour codes: if pay left out of "wages" is more than half of the total, the excess counts as wages.
  if v_rule and gross > 0 and w_pf < gross * 0.5 then
    notes := notes || format('Labour codes 50%% rule: Rs %s of excluded pay counted as wages', round(gross * 0.5 - w_pf, 2));
    w_pf := gross * 0.5;
  end if;
  if v_rule and gross > 0 and w_esi < gross * 0.5 then
    w_esi := gross * 0.5;
  end if;

  -- ---------------------------------------------------------------- Provident Fund
  if e.pf_applicable and w_pf > 0 then
    epf_wage := case when coalesce(es.pf_wage_mode, 'ceiling') = 'actual' then w_pf else hr._capped('pf_wage_ceiling', w_pf, m1) end;
    eps_ok := coalesce(es.eps_member, true)
              and (e.date_of_birth is null or e.date_of_birth + make_interval(years => coalesce(hr.rate('eps_age_limit', m1), 58)::int) > m1);
    eps_wage := case when eps_ok then hr._capped('eps_wage_ceiling', w_pf, m1) else 0 end;
    edli_wage := hr._capped('edli_wage_ceiling', w_pf, m1);
    pf_ee := round(epf_wage * coalesce(hr.rate('pf_employee_pct', m1), 12) / 100);
    er_total := round(epf_wage * coalesce(hr.rate('pf_employer_pct', m1), 12) / 100);
    eps_amt := round(eps_wage * coalesce(hr.rate('eps_pct', m1), 8.33) / 100);
    epf_er := er_total - eps_amt;
    vpf := round(w_pf * coalesce(es.vpf_pct, 0) / 100);
    edli := round(edli_wage * coalesce(hr.rate('edli_pct', m1), 0.5) / 100, 2);
    adm := round(epf_wage * coalesce(hr.rate('pf_admin_pct', m1), 0.5) / 100, 2);
    if not eps_ok then notes := notes || 'EPS does not apply (not a member or past the age limit): the whole employer 12% goes to EPF'::text; end if;
    if pf_ee > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PF_EE', 'label', 'Provident Fund (employee)', 'kind', 'deduction', 'amount', pf_ee)); end if;
    if vpf > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'VPF', 'label', 'Voluntary Provident Fund', 'kind', 'deduction', 'amount', vpf)); end if;
    if epf_er > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PF_ER', 'label', 'Provident Fund (employer, EPF share)', 'kind', 'employer', 'amount', epf_er)); end if;
    if eps_amt > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'EPS_ER', 'label', 'Pension (employer, EPS share)', 'kind', 'employer', 'amount', eps_amt)); end if;
    if edli > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'EDLI_ER', 'label', 'EDLI (employer)', 'kind', 'employer', 'amount', edli)); end if;
    if adm > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PF_ADMIN', 'label', 'PF admin charge (employer)', 'kind', 'employer', 'amount', adm)); end if;
  end if;

  -- ---------------------------------------------------------------- ESI
  if e.esi_applicable and w_esi > 0 then
    lim := hr.rate('esi_wage_limit', m1);
    ps := case when extract(month from m1) between 4 and 9 then make_date(extract(year from m1)::int, 4, 1)
               when extract(month from m1) >= 10 then make_date(extract(year from m1)::int, 10, 1)
               else make_date(extract(year from m1)::int - 1, 10, 1) end;
    select l.esi_covered into prev_cov from hr.stat_ledger l
     where l.org_id = p_org and l.employee_id = p_employee and l.month >= ps and l.month < m1 and l.esi_covered is not null
     order by l.month limit 1;
    esi_cov := coalesce(prev_cov, w_esi <= lim);
    if esi_cov then
      esi_ee := ceil(w_esi * coalesce(hr.rate('esi_employee_pct', m1), 0.75) / 100);
      esi_er := ceil(w_esi * coalesce(hr.rate('esi_employer_pct', m1), 3.25) / 100);
      if w_esi > lim then notes := notes || 'ESI continues to the end of the contribution period although wages are above the limit'::text; end if;
      lns := lns || jsonb_build_array(jsonb_build_object('code', 'ESI_EE', 'label', 'ESI (employee)', 'kind', 'deduction', 'amount', esi_ee),
                                      jsonb_build_object('code', 'ESI_ER', 'label', 'ESI (employer)', 'kind', 'employer', 'amount', esi_er));
    else
      notes := notes || 'ESI does not apply in this contribution period (wages above the limit)'::text;
    end if;
  end if;

  -- ---------------------------------------------------------------- Professional Tax
  fy := case when extract(month from m1) >= 4 then make_date(extract(year from m1)::int, 4, 1) else make_date(extract(year from m1)::int - 1, 4, 1) end;
  fy_end := (fy + interval '1 year')::date;
  select coalesce(sum(l.taxable), 0) as taxable, coalesce(sum(l.tds), 0) as tds, coalesce(sum(l.pt), 0) as pt,
         coalesce(sum(l.pf_ee + l.vpf), 0) as pf, count(*)::int as n, coalesce(sum(l.basic_amt), 0) as basic, coalesce(sum(l.hra_amt), 0) as hra
    into y from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee and l.month >= fy and l.month < m1;
  if e.pt_applicable and gross > 0 then
    if e.pstate is null then
      notes := notes || 'No work state is set, so Professional Tax was not deducted'::text;
    else
      select * into ptr from hr.pt_rule r where lower(r.state) = lower(e.pstate) and r.effective_from <= m_end order by r.effective_from desc limit 1;
      if not found then
        notes := notes || format('No Professional Tax slab is loaded for %s, so none was deducted', e.pstate);
      elsif ptr.levies then
        gkey := case when exists (select 1 from hr.pt_slab s where s.rule_id = ptr.id and s.gender = lower(coalesce(e.gender, ''))) then lower(e.gender) else 'any' end;
        wage := null;
        if ptr.frequency = 'monthly' then wage := gross;
        elsif extract(month from m1)::int = any (ptr.collect_months) then
          hs := (m1 - interval '5 months')::date;
          select count(*), coalesce(sum(l.gross), 0) into hn, hsum from hr.stat_ledger l
           where l.org_id = p_org and l.employee_id = p_employee and l.month >= hs and l.month < m1;
          wage := (hsum + gross) / (hn + 1) * 6;
        end if;
        if wage is not null then
          select s.amount, s.special_amount into amt, spec from hr.pt_slab s
           where s.rule_id = ptr.id and s.gender = gkey and wage >= s.wage_from and (s.wage_below is null or wage < s.wage_below);
          if ptr.special_month is not null and extract(month from m1)::int = ptr.special_month and spec is not null then amt := spec; end if;
          cap := ptr.annual_cap;
          pt := greatest(least(coalesce(amt, 0), cap - y.pt), 0);
          if pt > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PT', 'label', 'Professional Tax', 'kind', 'deduction', 'amount', pt)); end if;
        end if;
      end if;
    end if;
  end if;

  -- ---------------------------------------------------------------- Labour Welfare Fund
  if coalesce(es.lwf_applicable, true) and e.pstate is not null and gross > 0 then
    select * into lr from hr.lwf_rule r where lower(r.state) = lower(e.pstate) and r.effective_from <= m_end order by r.effective_from desc limit 1;
    if found and (lr.frequency = 'monthly' or extract(month from m1)::int = any (lr.collect_months)) then
      lwf_ee := lr.employee_amount; lwf_er := lr.employer_amount;
      if lwf_ee > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'LWF_EE', 'label', 'Labour Welfare Fund (employee)', 'kind', 'deduction', 'amount', lwf_ee)); end if;
      if lwf_er > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'LWF_ER', 'label', 'Labour Welfare Fund (employer)', 'kind', 'employer', 'amount', lwf_er)); end if;
    end if;
  end if;

  -- ---------------------------------------------------------------- Income tax (TDS)
  if tax_reg + tax_one > 0 then
    select * into dd from hr.tax_declaration where org_id = p_org and employee_id = p_employee and fy_start = fy;
    reg := coalesce(dd.regime, 'new');
    m_left := (extract(year from fy_end)::int - extract(year from m1)::int) * 12 + extract(month from fy_end)::int - extract(month from m1)::int;
    if e.date_of_leaving is not null and e.date_of_leaving >= m1 and e.date_of_leaving < fy_end then
      m_left := least(m_left, (extract(year from e.date_of_leaving)::int - extract(year from m1)::int) * 12
                              + extract(month from e.date_of_leaving)::int - extract(month from m1)::int + 1);
    end if;
    m_left := greatest(m_left, 1);
    t_proj := coalesce(dd.prev_income, 0) + y.taxable + tax_reg * m_left + tax_one;
    ann_pf := y.pf + (pf_ee + vpf) * m_left;
    ann_pt := y.pt + pt * m_left;
    ann_basic := basic_c * (m_left + y.n);
    ann_hra := hra_c * (m_left + y.n);
    ded := hr._tax_deductions(p_org, p_employee, fy, reg, ann_pf, ann_pt, ann_basic, ann_hra);
    rd := coalesce(hr.rate('tax_round_to', fy), 0);
    inc := greatest(t_proj - (ded ->> 'total')::numeric, 0);
    if rd > 1 then inc := round(inc / rd) * rd; end if;
    ann_tax := hr.income_tax(fy, reg, inc);
    remaining := ann_tax - coalesce(dd.prev_tds, 0) - y.tds;
    tds := greatest(round(remaining / m_left), 0);
    taxj := jsonb_build_object('regime', reg, 'months_left', m_left, 'projected_income', t_proj, 'deductions', ded, 'taxable_income', inc,
                               'annual_tax', ann_tax, 'already_deducted', coalesce(dd.prev_tds, 0) + y.tds, 'tds', tds);
    if tds > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'TDS', 'label', 'Income tax (TDS)', 'kind', 'deduction', 'amount', tds)); end if;
  end if;

  led := jsonb_build_object('state', e.pstate, 'gross', gross, 'code_wage', w_pf, 'basic_amt', basic_c, 'hra_amt', hra_c,
    'pf_wage', epf_wage, 'eps_wage', eps_wage, 'edli_wage', edli_wage, 'esi_wage', case when esi_cov then w_esi else 0 end,
    'taxable', tax_reg + tax_one, 'pf_ee', pf_ee, 'vpf', vpf, 'eps_er', eps_amt, 'epf_er', epf_er, 'edli_er', edli, 'pf_admin', adm,
    'esi_ee', esi_ee, 'esi_er', esi_er, 'esi_covered', esi_cov, 'pt', pt, 'lwf_ee', lwf_ee, 'lwf_er', lwf_er, 'tds', tds);
  return jsonb_build_object('lines', lns, 'notes', to_jsonb(notes), 'ledger', led, 'tax', taxj);
end $f$;

-- The contract with payroll (phase 3): what to deduct and what the employer adds, for one person and month.
--   p_lines  [{"code","kind":"earning"|"deduction","amount","pf_wage":bool,"esi_wage":bool,"taxable":bool}]
--   returns  {"lines":[{"code","label","kind":"deduction"|"employer","amount"}],"notes":[text]}
-- Codes returned: PF_EE, VPF, PF_ER, EPS_ER, EDLI_ER, PF_ADMIN, ESI_EE, ESI_ER, PT, LWF_EE, LWF_ER, TDS.
-- Pay components named BASIC, DA and HRA (and one-off codes such as BONUS, ARREARS) are recognised by code.
create or replace function hr.statutory_for_run(p_org uuid, p_month date, p_employee bigint, p_lines jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('lines', c -> 'lines', 'notes', c -> 'notes') from (select hr._stat_calc(p_org, p_month, p_employee, p_lines) c) x
$$;

-- Same with the working shown (tax projection, wage bases): for the tax projection screen and payslip notes.
create or replace function hr.statutory_detail(p_org uuid, p_month date, p_employee bigint, p_lines jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select hr._stat_calc(p_org, p_month, p_employee, p_lines)
$$;

-- Keep a person's month once the run is approved (payroll calls this; running it again replaces the row).
create or replace function hr.stat_post(p_org uuid, p_month date, p_employee bigint, p_lines jsonb,
                                        p_paid_days numeric default null, p_ncp_days numeric default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c jsonb; l jsonb; m1 date := date_trunc('month', p_month)::date;
begin
  if not hr._stat_write_ok(p_org) then raise exception 'Only payroll or the HR head can post statutory figures'; end if;
  -- the row being replaced must not feed its own calculation
  delete from hr.stat_ledger where org_id = p_org and employee_id = p_employee and month = m1;
  c := hr._stat_calc(p_org, m1, p_employee, p_lines);
  l := c -> 'ledger';
  insert into hr.stat_ledger (org_id, employee_id, month, state, gross, code_wage, basic_amt, hra_amt, pf_wage, eps_wage, edli_wage, esi_wage, taxable,
      pf_ee, vpf, eps_er, epf_er, edli_er, pf_admin, esi_ee, esi_er, esi_covered, pt, lwf_ee, lwf_er, tds, paid_days, ncp_days, posted_by)
  values (p_org, p_employee, m1, l ->> 'state', (l ->> 'gross')::numeric, (l ->> 'code_wage')::numeric, (l ->> 'basic_amt')::numeric, (l ->> 'hra_amt')::numeric,
      (l ->> 'pf_wage')::numeric, (l ->> 'eps_wage')::numeric, (l ->> 'edli_wage')::numeric, (l ->> 'esi_wage')::numeric, (l ->> 'taxable')::numeric,
      (l ->> 'pf_ee')::numeric, (l ->> 'vpf')::numeric, (l ->> 'eps_er')::numeric, (l ->> 'epf_er')::numeric, (l ->> 'edli_er')::numeric, (l ->> 'pf_admin')::numeric,
      (l ->> 'esi_ee')::numeric, (l ->> 'esi_er')::numeric, (l ->> 'esi_covered')::boolean, (l ->> 'pt')::numeric, (l ->> 'lwf_ee')::numeric, (l ->> 'lwf_er')::numeric,
      (l ->> 'tds')::numeric, p_paid_days, p_ncp_days, auth.uid());
  return jsonb_build_object('lines', c -> 'lines', 'notes', c -> 'notes');
end $$;

-- Re-open a month (payroll reversed): removes its rows so later months read the right history.
create or replace function hr.stat_unpost(p_org uuid, p_month date) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not hr._stat_write_ok(p_org) then raise exception 'Only payroll or the HR head can do this'; end if;
  delete from hr.stat_ledger where org_id = p_org and month = date_trunc('month', p_month)::date;
  get diagnostics n = row_count;
  return n;
end $$;

-- ============================================================ settings and declarations (functions)
create or replace function hr.save_stat_setting(p_org uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr._stat_write_ok(p_org) then raise exception 'You cannot change statutory settings'; end if;
  insert into hr.stat_setting (org_id) values (p_org) on conflict do nothing;
  update hr.stat_setting set
    legal_name = case when p_data ? 'legal_name' then nullif(btrim(p_data ->> 'legal_name'), '') else legal_name end,
    address = case when p_data ? 'address' then nullif(btrim(p_data ->> 'address'), '') else address end,
    tan = case when p_data ? 'tan' then nullif(upper(btrim(p_data ->> 'tan')), '') else tan end,
    employer_pan = case when p_data ? 'employer_pan' then nullif(upper(btrim(p_data ->> 'employer_pan')), '') else employer_pan end,
    pf_code = case when p_data ? 'pf_code' then nullif(upper(btrim(p_data ->> 'pf_code')), '') else pf_code end,
    esi_code = case when p_data ? 'esi_code' then nullif(btrim(p_data ->> 'esi_code'), '') else esi_code end,
    signatory_name = case when p_data ? 'signatory_name' then nullif(btrim(p_data ->> 'signatory_name'), '') else signatory_name end,
    signatory_title = case when p_data ? 'signatory_title' then nullif(btrim(p_data ->> 'signatory_title'), '') else signatory_title end,
    apply_wage_rule = case when p_data ? 'apply_wage_rule' then (p_data ->> 'apply_wage_rule')::boolean else apply_wage_rule end,
    bonus_min_wage = case when p_data ? 'bonus_min_wage' then nullif(p_data ->> 'bonus_min_wage', '')::numeric else bonus_min_wage end,
    bonus_min_wage_note = case when p_data ? 'bonus_min_wage_note' then nullif(btrim(p_data ->> 'bonus_min_wage_note'), '') else bonus_min_wage_note end,
    updated_at = now()
  where org_id = p_org;
end $$;

create or replace function hr.save_stat_registration(p_org uuid, p_kind text, p_state text, p_number text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr._stat_write_ok(p_org) then raise exception 'You cannot change statutory settings'; end if;
  if not (p_state = any (hr.states())) then raise exception 'Unknown state'; end if;
  if coalesce(btrim(p_number), '') = '' then
    delete from hr.stat_registration where org_id = p_org and kind = p_kind and state = p_state;
  else
    insert into hr.stat_registration (org_id, kind, state, number) values (p_org, p_kind, p_state, btrim(p_number))
    on conflict (org_id, kind, state) do update set number = excluded.number;
  end if;
end $$;

create or replace function hr.save_employee_stat(p_org uuid, p_employee bigint, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr._stat_write_ok(p_org) then raise exception 'You cannot change statutory options'; end if;
  if not exists (select 1 from hr.employee where org_id = p_org and id = p_employee) then raise exception 'Employee not found'; end if;
  insert into hr.employee_stat (org_id, employee_id) values (p_org, p_employee) on conflict do nothing;
  update hr.employee_stat set
    pf_wage_mode = case when p_data ? 'pf_wage_mode' then p_data ->> 'pf_wage_mode' else pf_wage_mode end,
    vpf_pct = case when p_data ? 'vpf_pct' then coalesce(nullif(p_data ->> 'vpf_pct', '')::numeric, 0) else vpf_pct end,
    eps_member = case when p_data ? 'eps_member' then (p_data ->> 'eps_member')::boolean else eps_member end,
    lwf_applicable = case when p_data ? 'lwf_applicable' then (p_data ->> 'lwf_applicable')::boolean else lwf_applicable end,
    fixed_term = case when p_data ? 'fixed_term' then (p_data ->> 'fixed_term')::boolean else fixed_term end,
    fixed_term_end = case when p_data ? 'fixed_term_end' then nullif(p_data ->> 'fixed_term_end', '')::date else fixed_term_end end,
    updated_at = now()
  where org_id = p_org and employee_id = p_employee;
end $$;

-- Form 124 data: the person (or payroll for them) declares the regime and the items.
--   p_data {"regime":"new|old","metro":bool,"prev_income":n,"prev_tds":n,"items":[{"code","amount","description","proof_key"}]}
create or replace function hr.save_tax_declaration(p_org uuid, p_employee bigint, p_fy date, p_data jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare d hr.tax_declaration; it jsonb; v_self boolean; v_code text; v_amt numeric; v_codes text[]; v_pay boolean;
begin
  v_self := hr.my_employee(p_org) is not null and p_employee = hr.my_employee(p_org);
  v_pay := hr._stat_write_ok(p_org);
  if not (v_self or v_pay) or not exists (select 1 from hr.employee where org_id = p_org and id = p_employee) then
    raise exception 'You cannot change this declaration';
  end if;
  if extract(month from p_fy) <> 4 or extract(day from p_fy) <> 1 then raise exception 'The year must start on 1 April'; end if;
  insert into hr.tax_declaration (org_id, employee_id, fy_start) values (p_org, p_employee, p_fy) on conflict do nothing;
  select * into d from hr.tax_declaration where org_id = p_org and employee_id = p_employee and fy_start = p_fy for update;
  if d.stage = 'proved' and not v_pay then raise exception 'Proofs are being checked; ask payroll to reopen your declaration'; end if;
  update hr.tax_declaration set
    regime = coalesce(p_data ->> 'regime', regime),
    metro = case when p_data ? 'metro' then (p_data ->> 'metro')::boolean else metro end,
    prev_income = case when p_data ? 'prev_income' and v_pay then coalesce(nullif(p_data ->> 'prev_income', '')::numeric, 0) else prev_income end,
    prev_tds = case when p_data ? 'prev_tds' and v_pay then coalesce(nullif(p_data ->> 'prev_tds', '')::numeric, 0) else prev_tds end,
    updated_at = now()
  where id = d.id;
  if p_data ? 'items' then
    select coalesce(array_agg(x ->> 'code'), '{}') into v_codes from jsonb_array_elements(p_data -> 'items') x;
    -- items that payroll already verified stay; the others not in the list are removed
    delete from hr.tax_decl_item where declaration_id = d.id and status <> 'verified' and code <> all (v_codes);
    for it in select * from jsonb_array_elements(p_data -> 'items') loop
      v_code := it ->> 'code'; v_amt := coalesce(nullif(it ->> 'amount', '')::numeric, 0);
      if not exists (select 1 from hr.tax_section s where s.code = v_code) then raise exception 'Unknown declaration item %', v_code; end if;
      insert into hr.tax_decl_item (org_id, declaration_id, employee_id, code, description, declared_amount, proof_key)
      values (p_org, d.id, p_employee, v_code, nullif(btrim(it ->> 'description'), ''), v_amt, nullif(it ->> 'proof_key', ''))
      on conflict (declaration_id, code) do update set
        description = excluded.description, declared_amount = excluded.declared_amount,
        proof_key = coalesce(excluded.proof_key, hr.tax_decl_item.proof_key),
        status = case when hr.tax_decl_item.declared_amount is distinct from excluded.declared_amount then 'declared' else hr.tax_decl_item.status end,
        verified_amount = case when hr.tax_decl_item.declared_amount is distinct from excluded.declared_amount then null else hr.tax_decl_item.verified_amount end;
    end loop;
  end if;
  return d.id;
end $$;

create or replace function hr.verify_tax_item(p_item bigint, p_amount numeric, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i hr.tax_decl_item;
begin
  select * into i from hr.tax_decl_item where id = p_item;
  if not found or not hr._stat_write_ok(i.org_id) then raise exception 'You cannot verify this item'; end if;
  if p_status not in ('declared', 'verified', 'rejected') then raise exception 'Unknown status'; end if;
  update hr.tax_decl_item set status = p_status, verified_amount = case when p_status = 'verified' then coalesce(p_amount, declared_amount) else null end,
         note = left(p_note, 300) where id = p_item;
end $$;

-- Move every declaration of a year to "proofs checked" (only verified amounts count) or back.
create or replace function hr.set_declaration_stage(p_org uuid, p_fy date, p_stage text) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not hr._stat_write_ok(p_org) then raise exception 'You cannot do this'; end if;
  if p_stage not in ('declared', 'proved') then raise exception 'Unknown stage'; end if;
  update hr.tax_declaration set stage = p_stage, updated_at = now() where org_id = p_org and fy_start = p_fy;
  get diagnostics n = row_count;
  return n;
end $$;

-- ============================================================ gratuity
insert into hr.stat_rate (code, effective_from, value, source) values
  ('pf_admin_min', '2014-09-01', 500, 'EPF admin charge minimum per establishment per month, applied on the challan')
on conflict do nothing;

-- Gratuity for one person if service ended on p_as_of: 15/26 x last wages x years, more than six months of the
-- last year counts as a full year, five years of service (one for fixed-term staff, or none on death or
-- disablement), capped. Last wages default to the latest code wage in the ledger.
create or replace function hr.gratuity_amount(p_org uuid, p_employee bigint, p_as_of date, p_last_wage numeric default null,
                                              p_exception boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare e hr.employee; es hr.employee_stat; a interval; yrs int; mon int; dy int; rounded int; wage numeric; minyrs numeric; cap numeric;
        ok boolean; amt numeric; exact numeric;
begin
  if auth.uid() is not null and not hr.can_see_pay(p_org, p_employee) then raise exception 'You cannot see salary figures'; end if;
  select * into e from hr.employee where org_id = p_org and id = p_employee;
  if not found then raise exception 'Employee not found'; end if;
  select * into es from hr.employee_stat where org_id = p_org and employee_id = p_employee;
  a := age(p_as_of + 1, e.date_of_joining);
  yrs := extract(year from a)::int; mon := extract(month from a)::int; dy := extract(day from a)::int;
  rounded := yrs + case when mon > coalesce(hr.rate('gratuity_round_months', p_as_of), 6)
                          or (mon = coalesce(hr.rate('gratuity_round_months', p_as_of), 6) and dy > 0) then 1 else 0 end;
  exact := yrs + mon / 12.0 + dy / 365.0;
  minyrs := case when coalesce(es.fixed_term, false) then hr.rate('gratuity_fixed_term_min_years', p_as_of) else hr.rate('gratuity_min_years', p_as_of) end;
  cap := hr.rate('gratuity_cap', p_as_of);
  wage := coalesce(p_last_wage, (select l.code_wage from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee and l.month <= p_as_of
                                  order by l.month desc limit 1));
  ok := e.gratuity_applicable and (p_exception or yrs >= minyrs);
  if wage is not null and ok then
    amt := least(round(wage * coalesce(hr.rate('gratuity_days', p_as_of), 15) / coalesce(hr.rate('gratuity_divisor', p_as_of), 26) * rounded), cap);
  end if;
  return jsonb_build_object('eligible', ok, 'completed_years', yrs, 'extra_months', mon, 'years_counted', rounded, 'service_years', round(exact, 4),
                            'last_wage', wage, 'amount', amt, 'cap', cap, 'min_years', minyrs, 'applicable', e.gratuity_applicable);
end $$;

-- Monthly provision report: for everyone in service, what has built up (wages x 15/26 x service years) and what
-- would be payable if they left on the date.
create or replace function hr.gratuity_accrual(p_org uuid, p_as_of date)
returns table (employee_id bigint, code text, full_name text, date_of_joining date, service_years numeric, wage numeric, provision numeric,
               payable_now numeric, eligible_now boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if not hr._stat_ok(p_org) then raise exception 'You cannot open statutory reports'; end if;
  perform hr.log_view(p_org, 'gratuity_report', null, null);
  return query
    select e.id, e.code, e.full_name, e.date_of_joining,
           round((p_as_of - e.date_of_joining + 1) / 365.25, 2), w.code_wage,
           case when w.code_wage is null then null else
             least(round(w.code_wage * coalesce(hr.rate('gratuity_days', p_as_of), 15) / coalesce(hr.rate('gratuity_divisor', p_as_of), 26)
                         * (p_as_of - e.date_of_joining + 1) / 365.25), hr.rate('gratuity_cap', p_as_of)) end,
           (g ->> 'amount')::numeric, (g ->> 'eligible')::boolean
    from hr.employee e
    left join lateral (select l.code_wage from hr.stat_ledger l where l.org_id = e.org_id and l.employee_id = e.id and l.month <= p_as_of
                       order by l.month desc limit 1) w on true
    left join lateral (select hr.gratuity_amount(e.org_id, e.id, p_as_of) as g) gg on true
    where e.org_id = p_org and e.gratuity_applicable and e.status <> 'left' and e.date_of_joining <= p_as_of
    order by e.code;
end $$;

-- ============================================================ bonus
-- Yearly bonus under the Code on Wages: each month's wages count up to the bigger of Rs 7,000 and the minimum
-- wage, only for months with wages up to Rs 21,000, at the chosen percentage (8.33 to 20), for people with at
-- least 30 days of pay in the year. Reads the ledger. The minimum wage is a setting (which one applies is unsettled).
create or replace function hr.bonus_calc(p_org uuid, p_fy date, p_pct numeric default null, p_min_wage numeric default null)
returns table (employee_id bigint, code text, full_name text, months integer, eligible_months integer, bonus_base numeric, days numeric, bonus numeric)
language plpgsql security definer set search_path = '' as $$
declare v_pct numeric; v_base numeric; v_elig numeric; v_days numeric; v_end date := (p_fy + interval '1 year')::date; ss hr.stat_setting;
begin
  if not hr._stat_ok(p_org) then raise exception 'You cannot open statutory reports'; end if;
  select * into ss from hr.stat_setting where org_id = p_org;
  v_pct := coalesce(p_pct, hr.rate('bonus_min_pct', p_fy));
  if v_pct < hr.rate('bonus_min_pct', p_fy) or v_pct > hr.rate('bonus_max_pct', p_fy) then
    raise exception 'Bonus must be between % and % percent', hr.rate('bonus_min_pct', p_fy), hr.rate('bonus_max_pct', p_fy);
  end if;
  v_base := greatest(hr.rate('bonus_calc_ceiling', p_fy), coalesce(p_min_wage, ss.bonus_min_wage, 0));
  v_elig := hr.rate('bonus_eligibility_wage', p_fy);
  v_days := hr.rate('bonus_min_days', p_fy);
  perform hr.log_view(p_org, 'bonus_report', null, null);
  return query
    select l.employee_id, e.code, e.full_name, count(*)::int, (count(*) filter (where l.code_wage <= v_elig))::int,
           coalesce(sum(least(l.code_wage, v_base)) filter (where l.code_wage <= v_elig), 0),
           coalesce(sum(coalesce(l.paid_days, 30)), 0),
           round(coalesce(sum(least(l.code_wage, v_base)) filter (where l.code_wage <= v_elig), 0) * v_pct / 100)
    from hr.stat_ledger l join hr.employee e on e.org_id = l.org_id and e.id = l.employee_id
    where l.org_id = p_org and l.month >= p_fy and l.month < v_end
    group by l.employee_id, e.code, e.full_name
    having coalesce(sum(coalesce(l.paid_days, 30)), 0) >= v_days
    order by e.code;
end $$;

-- ============================================================ files and returns
-- PF: the ECR 2.0 text file (11 fields per member, separated by #~#) and the challan totals.
create or replace function hr.ecr_file(p_org uuid, p_month date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m1 date := date_trunc('month', p_month)::date; v_file text; v_rows int; v_missing text[]; v_tot jsonb;
begin
  if not hr._stat_ok(p_org) then raise exception 'You cannot open statutory files'; end if;
  select string_agg(concat_ws('#~#', p.uan, upper(left(btrim(regexp_replace(e.full_name, '[^A-Za-z .]', '', 'g')), 85)),
           round(l.gross)::bigint, round(l.pf_wage)::bigint, round(l.eps_wage)::bigint, round(l.edli_wage)::bigint,
           round(l.pf_ee + l.vpf)::bigint, round(l.eps_er)::bigint, round(l.epf_er)::bigint, round(coalesce(l.ncp_days, 0))::bigint, 0), E'\n' order by e.code),
         count(*)::int
    into v_file, v_rows
    from hr.stat_ledger l join hr.employee e on e.org_id = l.org_id and e.id = l.employee_id
    join hr.employee_private p on p.org_id = l.org_id and p.employee_id = l.employee_id
   where l.org_id = p_org and l.month = m1 and l.pf_wage > 0 and p.uan is not null;
  select coalesce(array_agg(e.code order by e.code), '{}') into v_missing
    from hr.stat_ledger l join hr.employee e on e.org_id = l.org_id and e.id = l.employee_id
    left join hr.employee_private p on p.org_id = l.org_id and p.employee_id = l.employee_id
   where l.org_id = p_org and l.month = m1 and l.pf_wage > 0 and p.uan is null;
  select jsonb_build_object('epf_wage', coalesce(sum(l.pf_wage), 0), 'eps_wage', coalesce(sum(l.eps_wage), 0), 'edli_wage', coalesce(sum(l.edli_wage), 0),
           'ac01', coalesce(sum(l.pf_ee + l.vpf + l.epf_er), 0), 'ac10', coalesce(sum(l.eps_er), 0),
           'ac02', greatest(round(coalesce(sum(l.pf_admin), 0)), case when count(*) > 0 then hr.rate('pf_admin_min', m1) else 0 end),
           'ac21', round(coalesce(sum(l.edli_er), 0)), 'members', count(*))
    into v_tot from hr.stat_ledger l where l.org_id = p_org and l.month = m1 and l.pf_wage > 0;
  perform hr.log_export(p_org, 'pf_ecr', v_rows);
  return jsonb_build_object('file', coalesce(v_file, ''), 'rows', coalesce(v_rows, 0), 'missing_uan', to_jsonb(v_missing), 'totals', v_tot);
end $$;

-- ESI: the monthly contribution sheet (IP number, name, days, wages, reason code, last working day).
create or replace function hr.esi_return(p_org uuid, p_month date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m1 date := date_trunc('month', p_month)::date; v_file text; v_rows int; v_missing text[]; v_tot jsonb;
begin
  if not hr._stat_ok(p_org) then raise exception 'You cannot open statutory files'; end if;
  select 'IP Number,IP Name,No of Days for which wages paid/payable during the month,Total Monthly Wages,Reason Code for Zero workings days,Last Working Day'
         || coalesce(E'\n' || string_agg(concat_ws(',', p.esi_ip, '"' || replace(e.full_name, '"', '') || '"', round(coalesce(l.paid_days, 0))::bigint,
              round(l.esi_wage)::bigint, case when coalesce(l.paid_days, 1) = 0 then 1 else 0 end,
              case when e.date_of_leaving is not null and e.date_of_leaving >= m1 and e.date_of_leaving < (m1 + interval '1 month')
                   then to_char(e.date_of_leaving, 'DD/MM/YYYY') else '' end), E'\n' order by e.code), ''),
         count(*)::int
    into v_file, v_rows
    from hr.stat_ledger l join hr.employee e on e.org_id = l.org_id and e.id = l.employee_id
    join hr.employee_private p on p.org_id = l.org_id and p.employee_id = l.employee_id
   where l.org_id = p_org and l.month = m1 and l.esi_covered and p.esi_ip is not null;
  select coalesce(array_agg(e.code order by e.code), '{}') into v_missing
    from hr.stat_ledger l join hr.employee e on e.org_id = l.org_id and e.id = l.employee_id
    left join hr.employee_private p on p.org_id = l.org_id and p.employee_id = l.employee_id
   where l.org_id = p_org and l.month = m1 and l.esi_covered and p.esi_ip is null;
  select jsonb_build_object('wages', coalesce(sum(l.esi_wage), 0), 'employee', coalesce(sum(l.esi_ee), 0), 'employer', coalesce(sum(l.esi_er), 0),
                            'total', coalesce(sum(l.esi_ee + l.esi_er), 0), 'insured_people', count(*))
    into v_tot from hr.stat_ledger l where l.org_id = p_org and l.month = m1 and l.esi_covered;
  perform hr.log_export(p_org, 'esi_return', v_rows);
  return jsonb_build_object('file', v_file, 'rows', coalesce(v_rows, 0), 'missing_ip', to_jsonb(v_missing), 'totals', v_tot);
end $$;

-- Professional Tax return rows for a month, by state, with the registration number.
create or replace function hr.pt_return(p_org uuid, p_month date)
returns table (state text, registration text, employee_id bigint, code text, full_name text, gross numeric, pt numeric)
language plpgsql security definer set search_path = '' as $$
begin
  if not hr._stat_ok(p_org) then raise exception 'You cannot open statutory reports'; end if;
  perform hr.log_export(p_org, 'pt_return', null);
  return query
    select l.state, r.number, l.employee_id, e.code, e.full_name, l.gross, l.pt
    from hr.stat_ledger l join hr.employee e on e.org_id = l.org_id and e.id = l.employee_id
    left join hr.stat_registration r on r.org_id = l.org_id and r.kind = 'pt' and r.state = l.state
    where l.org_id = p_org and l.month = date_trunc('month', p_month)::date and l.pt > 0
    order by l.state, e.code;
end $$;

create or replace function hr.lwf_return(p_org uuid, p_month date)
returns table (state text, registration text, employee_id bigint, code text, full_name text, employee_share numeric, employer_share numeric)
language plpgsql security definer set search_path = '' as $$
begin
  if not hr._stat_ok(p_org) then raise exception 'You cannot open statutory reports'; end if;
  perform hr.log_export(p_org, 'lwf_return', null);
  return query
    select l.state, r.number, l.employee_id, e.code, e.full_name, l.lwf_ee, l.lwf_er
    from hr.stat_ledger l join hr.employee e on e.org_id = l.org_id and e.id = l.employee_id
    left join hr.stat_registration r on r.org_id = l.org_id and r.kind = 'lwf' and r.state = l.state
    where l.org_id = p_org and l.month = date_trunc('month', p_month)::date and (l.lwf_ee > 0 or l.lwf_er > 0)
    order by l.state, e.code;
end $$;

-- A person's tax for a whole year from what was actually posted (used by Form 130 and Form 138 quarter 4).
create or replace function hr._annual_summary(p_org uuid, p_employee bigint, p_fy date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s record; dd hr.tax_declaration; reg text; ded jsonb; inc numeric; tax numeric; rd numeric := coalesce(hr.rate('tax_round_to', p_fy), 0);
        v_prev numeric; v_prevtds numeric; months jsonb;
begin
  select coalesce(sum(l.gross), 0) as gross, coalesce(sum(l.taxable), 0) as taxable, coalesce(sum(l.tds), 0) as tds, coalesce(sum(l.pt), 0) as pt,
         coalesce(sum(l.pf_ee + l.vpf), 0) as pf, coalesce(sum(l.basic_amt), 0) as basic, coalesce(sum(l.hra_amt), 0) as hra, count(*)::int as n
    into s from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee and l.month >= p_fy and l.month < (p_fy + interval '1 year');
  select * into dd from hr.tax_declaration where org_id = p_org and employee_id = p_employee and fy_start = p_fy;
  reg := coalesce(dd.regime, 'new'); v_prev := coalesce(dd.prev_income, 0); v_prevtds := coalesce(dd.prev_tds, 0);
  ded := hr._tax_deductions(p_org, p_employee, p_fy, reg, s.pf, s.pt, s.basic, s.hra);
  inc := greatest(v_prev + s.taxable - (ded ->> 'total')::numeric, 0);
  if rd > 1 then inc := round(inc / rd) * rd; end if;
  tax := hr.income_tax(p_fy, reg, inc);
  select coalesce(jsonb_agg(jsonb_build_object('month', l.month, 'gross', l.gross, 'taxable', l.taxable, 'tds', l.tds) order by l.month), '[]'::jsonb) into months
    from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee and l.month >= p_fy and l.month < (p_fy + interval '1 year');
  return jsonb_build_object('regime', reg, 'salary_this_employer', s.taxable, 'gross_this_employer', s.gross, 'previous_income', v_prev,
    'total_income', v_prev + s.taxable, 'deductions', ded, 'taxable_income', inc, 'tax_payable', tax,
    'tds_this_employer', s.tds, 'tds_previous', v_prevtds, 'tds_total', s.tds + v_prevtds, 'balance', tax - s.tds - v_prevtds,
    'professional_tax', s.pt, 'employee_pf', s.pf, 'months', months);
end $$;

-- Form 130 (the yearly tax certificate, replacing Form 16): everything the printable page shows. The PAN is opened
-- here, so the opening is logged. Challan details (BSR code, serial, date) come from the organisation's own records.
create or replace function hr.form130_data(p_org uuid, p_employee bigint, p_fy date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; ss hr.stat_setting; s hr.employee_secret; v_pan text; v_des text; v_q jsonb;
begin
  select * into e from hr.employee where org_id = p_org and id = p_employee;
  if not found or not hr.can_reveal(p_org, p_employee) or not hr.can_see_pay(p_org, p_employee) then raise exception 'You cannot open this certificate'; end if;
  select * into ss from hr.stat_setting where org_id = p_org;
  select * into s from hr.employee_secret where org_id = p_org and employee_id = p_employee;
  if s.pan_enc is not null then v_pan := extensions.pgp_sym_decrypt(s.pan_enc, hr._org_key(p_org)); end if;
  perform hr._pii_log(p_org, p_employee, 'reveal_pan_bank');
  select d.name into v_des from hr.designation d where d.org_id = e.org_id and d.id = e.designation_id;
  select coalesce(jsonb_object_agg('q' || q.n, q.t), '{}'::jsonb) into v_q from (
    select ((extract(month from l.month)::int + 8) % 12) / 3 + 1 as n, sum(l.tds) as t
    from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee and l.month >= p_fy and l.month < (p_fy + interval '1 year') group by 1) q;
  return jsonb_build_object('fy_start', p_fy,
    'employer', jsonb_build_object('name', coalesce(ss.legal_name, (select o.name from core.organisation o where o.id = p_org)), 'address', ss.address,
                                   'tan', ss.tan, 'pan', ss.employer_pan, 'signatory', ss.signatory_name, 'signatory_title', ss.signatory_title),
    'employee', jsonb_build_object('code', e.code, 'name', e.full_name, 'pan', v_pan, 'designation', v_des, 'joined', e.date_of_joining, 'left', e.date_of_leaving),
    'tds_by_quarter', v_q, 'summary', hr._annual_summary(p_org, p_employee, p_fy));
end $$;

-- Form 138 (quarterly return of tax deducted on salary, replacing 24Q): the data to key in or import into the
-- return preparation utility. One row per person and month, with PANs (opened and logged as an export). Quarter 4
-- also carries each person's yearly tax computation. Not a validated filing file: prepare and upload.
create or replace function hr.form138_data(p_org uuid, p_fy date, p_quarter integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ss hr.stat_setting; q1 date; q2 date; v_rows jsonb; v_csv text; v_problems text[]; v_annual jsonb := null; v_tot jsonb; kk text;
begin
  if not hr._stat_ok(p_org) then raise exception 'You cannot open statutory files'; end if;
  if p_quarter not between 1 and 4 then raise exception 'Quarter must be 1 to 4'; end if;
  select * into ss from hr.stat_setting where org_id = p_org;
  q1 := (p_fy + make_interval(months => (p_quarter - 1) * 3))::date; q2 := (q1 + interval '3 months')::date;
  kk := hr._org_key(p_org);
  create temp table if not exists _f138 (code text, name text, pan text, month date, gross numeric, taxable numeric, tds numeric, regime text) on commit drop;
  delete from _f138;
  insert into _f138
    select e.code, e.full_name, case when s.pan_enc is null then null else extensions.pgp_sym_decrypt(s.pan_enc, kk) end, l.month, l.gross, l.taxable, l.tds,
           coalesce(d.regime, 'new')
    from hr.stat_ledger l join hr.employee e on e.org_id = l.org_id and e.id = l.employee_id
    left join hr.employee_secret s on s.org_id = l.org_id and s.employee_id = l.employee_id
    left join hr.tax_declaration d on d.org_id = l.org_id and d.employee_id = l.employee_id and d.fy_start = p_fy
    where l.org_id = p_org and l.month >= q1 and l.month < q2 and (l.taxable > 0 or l.tds > 0);
  select coalesce(jsonb_agg(to_jsonb(f) order by f.code, f.month), '[]'::jsonb) into v_rows from _f138 f;
  select 'Quarter,Employee code,PAN,Name,Month,Gross salary,Taxable salary,Tax deducted,Regime'
         || coalesce(E'\n' || string_agg(concat_ws(',', 'Q' || p_quarter, f.code, coalesce(f.pan, ''), '"' || replace(f.name, '"', '') || '"',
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
end $$;

-- ============================================================ grants
do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'hr'::regnamespace
           and p.proname in ('rate', '_stat_ok', '_stat_write_ok', '_capped', '_slab_tax', '_tax_core', 'income_tax', '_tax_deductions', '_stat_calc',
                             'statutory_for_run', 'statutory_detail', 'stat_post', 'stat_unpost', 'save_stat_setting', 'save_stat_registration',
                             'save_employee_stat', 'save_tax_declaration', 'verify_tax_item', 'set_declaration_stage', 'gratuity_amount',
                             'gratuity_accrual', 'bonus_calc', 'ecr_file', 'esi_return', 'pt_return', 'lwf_return', '_annual_summary', 'form130_data', 'form138_data')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname like '\_%' then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
end $g$;

notify pgrst, 'reload schema';
commit;
