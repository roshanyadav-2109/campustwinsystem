-- Eternity Finance, tax package E, part 2 (0333): TDS, tax-aware posting, Form 140 data file.
-- Needs 0332 (profile, voucher_tax, journal helper) and 0327 (credit and debit notes).
--
-- What this does
--   * Deducts TDS on a purchase bill when it is posted (threshold, with or without PAN, lower-deduction certificate, declaration),
--     moves what is deducted from the vendor to TDS payable through a journal that settles part of the bill, so the bill shows the
--     net still due. Cancelling the bill cancels that journal first.
--   * Records challans (BSR code, serial, date) and the bank entry; TDS receivable when a customer deducted tax from our invoice.
--   * Builds the quarterly return data file for Form 140 (replaces 26Q for resident non-salary payments, from tax year 2026-27) in the
--     layout published by Protean (NSDL e-Gov): "File Format for Form Number 140 Q1 to Q4 Version 1.2" (file dated 22 Jul 2026),
--     for RPU/FVU 1.2. Field counts: file header 18, batch header 72, challan 30, deductee 45; ^ delimited, CR LF line ends.
--     The customer validates it in Protean's File Validation Utility with the .csi challan file and files it on the income-tax portal.
--     Eternity never files. Salary TDS (Form 138) stays in the HR product.
--   * Rates, thresholds and the no-PAN rate are dated rows marked "unverified" until a CA confirms them against section 393 of the
--     Income-tax Act 2025 (secondary sources only were available). Section codes, flags and the layout come from the Protean sheet.
-- TDS is whole rupees. Idempotent.

begin;

-- ------------------------------------------------------------ reference data
create table if not exists fin.tds_section_ref (
  section_code text primary key check (section_code ~ '^[0-9]{4}$'),   -- the 4-digit code used in the return (Protean Annexure 2)
  new_section  text not null,                                          -- section 393 table serial number, Income-tax Act 2025
  old_section  text,                                                   -- the same payment under the 1961 Act (where known)
  name         text not null
);

create table if not exists fin.tds_flag_ref (   -- which reason flags the return accepts for which section code (Protean Annexure 6)
  flag         text not null check (flag ~ '^[A-Z]$'),
  section_code text not null references fin.tds_section_ref (section_code),
  primary key (flag, section_code)
);
create table if not exists fin.tds_flag_meaning (
  flag    text primary key,
  meaning text not null
);

create table if not exists fin.tds_rate_ref (
  section_code     text not null references fin.tds_section_ref (section_code),
  valid_from       date not null,
  valid_to         date,
  rate             numeric(7,4) not null check (rate >= 0),
  rate_no_pan      numeric(7,4) not null check (rate_no_pan >= 0),
  threshold_single numeric(15,2),         -- no tax if one payment is not more than this (and the yearly test below is not crossed)
  threshold_year   numeric(15,2),         -- no tax until payments to the same person in the year add up to more than this
  min_prev_turnover numeric(15,2),        -- applies only to a payer whose turnover in the year before was above this
  verified         boolean not null default false,
  source           text,
  primary key (section_code, valid_from)
);

alter table fin.tds_section_ref  enable row level security;
alter table fin.tds_flag_ref     enable row level security;
alter table fin.tds_flag_meaning enable row level security;
alter table fin.tds_rate_ref     enable row level security;
do $$
declare t text;
begin
  foreach t in array array['tds_section_ref', 'tds_flag_ref', 'tds_flag_meaning', 'tds_rate_ref'] loop
    execute format('drop policy if exists %1$s_read on fin.%1$s', t);
    execute format('create policy %1$s_read on fin.%1$s for select to authenticated using (true)', t);
  end loop;
end $$;

-- Section codes, flags and meanings: Protean 'File Format for Form Number 140 Q1 to Q4 Version 1.2', Annexures 2 and 6.
insert into fin.tds_section_ref (section_code, new_section, old_section, name) values
  ('1004', '392(7)', null, 'Any payment of accumulated balance due to an employee'),
  ('1005', '393(1) [Table: Sl. No. 1(i)]', '194D', 'Commission or brokerage - insurance'),
  ('1006', '393(1) [Table: Sl. No. 1(ii)]', '194H', 'Commission or Brokerage - others'),
  ('1008', '393(1) [Table: Sl. No. 2(ii).D(a)]', '194I(a)', 'Rent on machinery etc.- specified person'),
  ('1009', '393(1) [Table: Sl. No. 2(ii).D(b)]', '194I(b)', 'Rent other than machinery etc.- specified person'),
  ('1011', '393(1) [Table: Sl. No. 3(ii)]', null, 'Payment on any consideration, not being consideration in kind, under the agreement referred to in section 67(14).'),
  ('1012', '393(1) [Table: Sl. No. 3(iii)]', '194LA', 'Payment of Compensation on Acquisition of Certain Immovable Property'),
  ('1013', '393(1) [Table: Sl. No. 4(i)]', null, 'Income payable to a resident assessee in respect of Units of a specified Mutual Fund specified under Schedule VII (Table: Sl. No. 20 or 21) or units from the Administrator of the specified undertaking or units from specified company'),
  ('1014', '393(1) [Table: Sl. No. 4(ii)]', null, 'Certain income in the form of interest from units of a business trust to a resident unit holder'),
  ('1015', '393(1) [Table: Sl. No. 4(ii)]', null, 'Certain income in the form of dividend from units of a business trust to a resident unit holder'),
  ('1016', '393(1) [Table: Sl. No. 4(ii)]', null, 'Certain income in the form of Renting from units of a business trust being a real estate investment trust to a resident unit holder'),
  ('1017', '393(1) [Table: Sl. No. 4(iii)]', null, 'Any income, other than that proportion of income which is exempt under Schedule V [Table: Sl. No. 2], in respect of units of an investment fund specified in section 224, payable to its unitholder.'),
  ('1018', '393(1) [Table: Sl. No. 4(iv)]', null, 'Any income, in respect of an investment in a securitisation trust specified in section 221 to an investor.'),
  ('1019', '393(1) [Table: Sl. No. 5(i)]', '193', 'Any income by way of Interest on securities'),
  ('1020', '393(1) [Table: Sl. No. 5(ii).D(a)]', '194A', 'Any income by way of interest other than interest on securities, in case of deductee/payee is a senior citizen'),
  ('1021', '393(1) [Table: Sl. No. 5(ii).D(b)]', '194A', 'Any income by way of interest other than interest on securities, in case of deductee/payee is other than senior citizen'),
  ('1022', '393(1) [Table: Sl. No. 5(iii)]', '194A', 'Any income being interest other than interest on securities'),
  ('1023', '393(1) [Table: Sl. No. 6(i).D(a)]', '194C', 'Any sum for carrying out any work (including supply of labour for carrying out any work) in pursuance of a contract between the contractor and a designated person – if contractor is individual or Hindu undivided family'),
  ('1024', '393(1) [Table: Sl. No. 6(i).D(b)]', '194C', 'Any sum for carrying out any work (including supply of labour for carrying out any work) in pursuance of a contract between the contractor and a designated person – if contractor is a person other than individual or Hindu undivided family'),
  ('1026', '393(1) [Table: Sl. No. 6(iii).D(a)]', '194J(a)', 'Any sum by way of–– (a) fees for technical services (not being a professional services); or (b) royalty in the nature of consideration for sale, distribution or exhibition of cinematographic films; or (c) payee, engaged only in the business of operation of call centre'),
  ('1027', '393(1) [Table: Sl. No. 6(iii).D(b)]', '194J(b)', 'Any sum by way of–– (a) fees for professional services; or (b) any sum referred to in section 26(2)(h)'),
  ('1028', '393(1) [Table: Sl. No. 6(iii).D(b)]', '194J', 'Any sum by way of remuneration or fees or commission by whatever name called, other than those on which tax is deductible under section 392, to a director of a company'),
  ('1029', '393(1) [Table: Sl. No. 7]', '194', 'Any dividends (including on preference shares) declared.'),
  ('1030', '393(1) [Table: Sl. No. 8(i)]', '194DA', 'Any sum under a life insurance policy, including the sum allocated as bonus on such policy, other than the amount not includible in the total income under Schedule II [Table: Sl. No. 2]'),
  ('1031', '393(1) [Table: Sl. No. 8(ii)]', '194Q', 'Any sum for purchase of any goods'),
  ('1033', '393(1) [Table: Sl. No. 8(iv)]', '194R', 'Any benefit or perquisite, whether convertible into money or not, arising from business or the exercise of a profession of any resident.'),
  ('1034', '393(1) [Table: Sl. No. 8(iv)] Note 6', null, 'Benefits or perquisites of business or profession where such benefit is provided in kind or where part in cash is not sufficient to meet tax liability and tax required to be deducted is paid before such benefit is released'),
  ('1035', '393(1) [Table: Sl. No. 8(v)]', '194O', 'Sale of goods or provision of services by an e-commerce participant, facilitated by an e-commerce operator through its digital or electronic facility or platform. - any e commerce operator'),
  ('1037', '393(1) [Table: Sl. No. 8(vi)]', '194S', 'Any sum by way of consideration for transfer of a virtual digital asset by other than Individual or Hindu Undivided Family.'),
  ('1038', '393(1) [Table: Sl. No. 8(vi)] Note 6', null, 'Any sum by way of consideration, whether in cash or in kind or partly in cash and partly in kind, for transfer of a virtual digital asset.'),
  ('1058', '393(3) [Table: Sl. No. 1]', '194B', 'Any income by way of winnings (other than winnings from Sl. No. 2 of the table at section 393(3)) from–– (a) any lottery; or (b) crossword puzzle; or (c) card game and other game of any sort; or (d) gambling or betting of any form or nature whatsoever'),
  ('1059', '393(3) [Table: Sl. No. 1] Note 2', null, 'Any income by way of winnings (other than winnings from Sl. No. 2 of the table at section 393(3)) from–– (a) any lottery; or (b) crossword puzzle; or (c) card game and other game of any sort; or (d) gambling or betting of any form or nature whatsoever where consideration, is made in kind or cash is '),
  ('1060', '393(3) [Table: Sl. No. 2]', null, 'Any income by way of winnings from online game.'),
  ('1061', '393(3) [Table: Sl. No. 2] Note 2', null, 'Any income by way of winnings from online games, is made in kind or cash is not sufficient to meet the tax liability and tax has been paid before such winnings are released'),
  ('1062', '393(3) [Table: Sl. No. 3]', '194BB', 'Any income by way of winnings from any horse race.'),
  ('1063', '393(3) [Table: Sl. No. 4]', '194G', 'Any income, credited or paid to a person, who is or has been stocking, distributing, purchasing or selling lottery tickets, by way of commission, remuneration or prize (by whatever name called) on such tickets'),
  ('1064', '393(3) [Table: Sl. No. 5.D(a)]', null, 'Payment of certain amounts in cash by bank/ post office / co-operative society to a deductee being a co-operative society'),
  ('1065', '393(3) [Table: Sl. No. 5.D(b)]', null, 'Payment of certain amounts in cash by bank/ post office / co-operative society to a deductee being a person other than co-operative society'),
  ('1066', '393(3) [Table: Sl. No. 6]', '194EE', 'Any amount referred to in section 80CCA(2)(a) of the Income-tax Act, 1961 (43 of 1961).'),
  ('1067', '393(3) [Table: Sl. No. 7]', null, 'Any sum in the nature of salary, remuneration, commission, bonus or interest paid to a partner of the firm or credited to his account (including capital account).')
on conflict (section_code) do update set new_section = excluded.new_section, old_section = excluded.old_section, name = excluded.name;

insert into fin.tds_flag_ref (flag, section_code) values
  ('A', '1004'),
  ('A', '1005'),
  ('A', '1006'),
  ('A', '1008'),
  ('A', '1009'),
  ('A', '1011'),
  ('A', '1012'),
  ('A', '1013'),
  ('A', '1014'),
  ('A', '1015'),
  ('A', '1016'),
  ('A', '1017'),
  ('A', '1018'),
  ('A', '1019'),
  ('A', '1020'),
  ('A', '1021'),
  ('A', '1022'),
  ('A', '1023'),
  ('A', '1024'),
  ('A', '1026'),
  ('A', '1027'),
  ('A', '1028'),
  ('A', '1029'),
  ('A', '1030'),
  ('A', '1031'),
  ('A', '1033'),
  ('A', '1034'),
  ('A', '1035'),
  ('A', '1037'),
  ('A', '1038'),
  ('A', '1058'),
  ('A', '1059'),
  ('A', '1060'),
  ('A', '1061'),
  ('A', '1062'),
  ('A', '1063'),
  ('A', '1064'),
  ('A', '1065'),
  ('A', '1066'),
  ('A', '1067'),
  ('B', '1004'),
  ('B', '1005'),
  ('B', '1008'),
  ('B', '1009'),
  ('B', '1013'),
  ('B', '1019'),
  ('B', '1020'),
  ('B', '1021'),
  ('B', '1022'),
  ('B', '1029'),
  ('B', '1030'),
  ('C', '1004'),
  ('C', '1005'),
  ('C', '1006'),
  ('C', '1008'),
  ('C', '1009'),
  ('C', '1011'),
  ('C', '1012'),
  ('C', '1013'),
  ('C', '1014'),
  ('C', '1015'),
  ('C', '1016'),
  ('C', '1017'),
  ('C', '1018'),
  ('C', '1019'),
  ('C', '1020'),
  ('C', '1021'),
  ('C', '1022'),
  ('C', '1023'),
  ('C', '1024'),
  ('C', '1026'),
  ('C', '1027'),
  ('C', '1028'),
  ('C', '1029'),
  ('C', '1030'),
  ('C', '1031'),
  ('C', '1033'),
  ('C', '1034'),
  ('C', '1035'),
  ('C', '1037'),
  ('C', '1038'),
  ('C', '1058'),
  ('C', '1059'),
  ('C', '1060'),
  ('C', '1061'),
  ('C', '1062'),
  ('C', '1063'),
  ('C', '1064'),
  ('C', '1065'),
  ('C', '1066'),
  ('C', '1067'),
  ('D', '1020'),
  ('D', '1021'),
  ('D', '1022'),
  ('E', '1004'),
  ('E', '1005'),
  ('E', '1006'),
  ('E', '1008'),
  ('E', '1009'),
  ('E', '1011'),
  ('E', '1012'),
  ('E', '1013'),
  ('E', '1014'),
  ('E', '1015'),
  ('E', '1016'),
  ('E', '1017'),
  ('E', '1018'),
  ('E', '1019'),
  ('E', '1020'),
  ('E', '1021'),
  ('E', '1022'),
  ('E', '1023'),
  ('E', '1024'),
  ('E', '1026'),
  ('E', '1027'),
  ('E', '1028'),
  ('E', '1029'),
  ('E', '1030'),
  ('E', '1031'),
  ('E', '1033'),
  ('E', '1034'),
  ('E', '1035'),
  ('E', '1037'),
  ('E', '1038'),
  ('E', '1058'),
  ('E', '1059'),
  ('E', '1060'),
  ('E', '1061'),
  ('E', '1062'),
  ('E', '1063'),
  ('E', '1064'),
  ('E', '1065'),
  ('E', '1066'),
  ('E', '1067'),
  ('N', '1064'),
  ('N', '1065'),
  ('O', '1015'),
  ('P', '1029'),
  ('Q', '1020'),
  ('Q', '1021'),
  ('Q', '1022'),
  ('S', '1031'),
  ('T', '1023'),
  ('T', '1024'),
  ('Y', '1004'),
  ('Y', '1005'),
  ('Y', '1006'),
  ('Y', '1012'),
  ('Y', '1013'),
  ('Y', '1019'),
  ('Y', '1020'),
  ('Y', '1021'),
  ('Y', '1022'),
  ('Y', '1023'),
  ('Y', '1024'),
  ('Y', '1026'),
  ('Y', '1027'),
  ('Y', '1029'),
  ('Y', '1030'),
  ('Y', '1031'),
  ('Y', '1033'),
  ('Y', '1034'),
  ('Y', '1035'),
  ('Y', '1037'),
  ('Y', '1038'),
  ('Y', '1058'),
  ('Y', '1059'),
  ('Y', '1062'),
  ('Y', '1063'),
  ('Y', '1066'),
  ('Y', '1067'),
  ('Z', '1005'),
  ('Z', '1006'),
  ('Z', '1008'),
  ('Z', '1017'),
  ('Z', '1019'),
  ('Z', '1023'),
  ('Z', '1024'),
  ('Z', '1026'),
  ('Z', '1027'),
  ('Z', '1028'),
  ('Z', '1029')
on conflict do nothing;

insert into fin.tds_flag_meaning (flag, meaning) values
  ('A', 'Flag A - “Lower deduction” or “no deduction” is on account of a certificate under section 395(1)'),
  ('B', 'No deduction is on account of declaration under section 393(6)'),
  ('C', 'Deduction is on higher rate under section 397(2) on account of non-furnishing of PAN'),
  ('D', 'No deduction or lower deduction is on account of payment made to a person or class of person on account of notification issued under section 194A(5) of the Income-tax Act, 1961 or being issued under section 400(1) of the Act'),
  ('E', 'No deduction is on account of payment being made to a person referred to in Board Circular No. 3 of 2002 dated 28th June, 2002 or Board Circular No. 11 of 2002 dated 22nd November, 2002 or Board Circular No. 18/2017 dated 29th May, 2017'),
  ('N', 'No deduction is on account of payment made to a person referred to in section 393(4) [Table: Sl. No. 18] of the Act or on account of notification issued under fifth proviso to section 194N of the Income-tax Act, 1961'),
  ('O', 'No deduction as per the provisions of section 393(4) [Table: Sl. No. 5]'),
  ('P', 'No deduction is on account of payment of dividend made to a business trust referred to in section 393(4) [Table: Sl. No. 10(d)] or in view of any notification issued under section 393(4) [Table: Sl. No. 10(e)]'),
  ('Q', 'No deduction is on account of payment made to an entity referred to in section 393(4) Table: [Sl. No. 7(c)(v)]'),
  ('S', 'No deduction is in view of the tax being deductible or collectible under any provision of the Act w.r.t. transaction referred in section 393(1) [Table Sl. No. 8(ii)] Note 1(a)'),
  ('T', 'No deduction is on account of deductee/payee being transporter. PAN of deductee/payee is mandatory {section 393(4) [Table: Sl. No. 8]}'),
  ('Y', 'No deduction is on account of payment below threshold limit as specified in the Act'),
  ('Z', 'No deduction or lower deduction is on account of payment in view of notification issued under section 400(1) of the Act')
on conflict (flag) do update set meaning = excluded.meaning;


-- Dated rates and thresholds. UNVERIFIED: secondary sources (Finance Act 2025 figures as reported); confirm against the section 393 table.
insert into fin.tds_rate_ref (section_code, valid_from, rate, rate_no_pan, threshold_single, threshold_year, min_prev_turnover, verified, source) values
  ('1006', '2025-04-01', 2,   20, null,   20000,   null,        false, 'commission or brokerage (old 194H): 2%, Rs 20,000 a year; secondary sources'),
  ('1008', '2025-04-01', 2,   20, null,   600000,  null,        false, 'rent of machinery, plant, equipment (old 194I(a)): 2%, Rs 6 lakh a year; secondary sources'),
  ('1009', '2025-04-01', 10,  20, null,   600000,  null,        false, 'rent of land, building, furniture (old 194I(b)): 10%, Rs 6 lakh a year; secondary sources'),
  ('1020', '2025-04-01', 10,  20, null,   100000,  null,        false, 'interest other than on securities, senior citizen (old 194A): 10%, Rs 1 lakh; secondary sources'),
  ('1021', '2025-04-01', 10,  20, null,   10000,   null,        false, 'interest other than on securities, others, paid by a non-bank (old 194A): 10%, Rs 10,000; secondary sources'),
  ('1023', '2025-04-01', 1,   20, 30000,  100000,  null,        false, 'contractor, individual or HUF (old 194C): 1%, Rs 30,000 a payment or Rs 1 lakh a year; secondary sources'),
  ('1024', '2025-04-01', 2,   20, 30000,  100000,  null,        false, 'contractor, other than individual or HUF (old 194C): 2%, Rs 30,000 a payment or Rs 1 lakh a year; secondary sources'),
  ('1026', '2025-04-01', 2,   20, null,   50000,   null,        false, 'fees for technical services (old 194J(a)): 2%, Rs 50,000 a year; secondary sources'),
  ('1027', '2025-04-01', 10,  20, null,   50000,   null,        false, 'professional fees (old 194J(b)): 10%, Rs 50,000 a year; secondary sources'),
  ('1028', '2025-04-01', 10,  20, null,   null,    null,        false, 'director remuneration other than salary (old 194J): 10%, no threshold; secondary sources'),
  ('1031', '2025-04-01', 0.1, 5,  null,   5000000, 100000000,   false, 'purchase of goods (old 194Q): 0.1% above Rs 50 lakh a year, payer turnover above Rs 10 crore; secondary sources')
on conflict (section_code, valid_from) do nothing;

insert into fin.tax_param (key, valid_from, value, note, source, verified) values
  ('tds_deposit_day',            '2025-04-01', 7,   'tax deducted in a month is deposited by this day of the next month (30 April for March)', 'TDS deposit rule; confirm the Income-tax Rules 2026 wording', false),
  ('tds_interest_late_deposit',  '2025-04-01', 1.5, 'per month or part of a month, from the date of deduction to the date of deposit', 'old section 201(1A)(ii); the new Act section is not confirmed', false),
  ('tds_interest_late_deduction','2025-04-01', 1,   'per month or part of a month, from the date tax was deductible to the date deducted', 'old section 201(1A)(i); the new Act section is not confirmed', false)
on conflict (key, valid_from) do nothing;

-- ------------------------------------------------------------ per organisation
alter table fin.tax_profile
  add column if not exists tan             text check (tan is null or tan ~ '^[A-Z]{4}[0-9]{5}[A-Z]$'),
  add column if not exists pan             text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  add column if not exists deductor_type   text check (deductor_type is null or deductor_type ~ '^[A-Z]$'),
  add column if not exists deductor_name   text check (deductor_name is null or char_length(deductor_name) <= 75),
  add column if not exists d_addr1         text check (d_addr1 is null or char_length(d_addr1) <= 25),
  add column if not exists d_addr2         text check (d_addr2 is null or char_length(d_addr2) <= 25),
  add column if not exists d_addr3         text check (d_addr3 is null or char_length(d_addr3) <= 25),
  add column if not exists d_district      text check (d_district is null or char_length(d_district) <= 25),
  add column if not exists d_state         text check (d_state is null or d_state ~ '^[0-9]{2}$'),     -- GST state code; converted to the TDS code on output
  add column if not exists d_pin           text check (d_pin is null or d_pin ~ '^[0-9]{6}$'),
  add column if not exists d_email         text check (d_email is null or d_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column if not exists d_phone         text check (d_phone is null or d_phone ~ '^[0-9]{10}$'),
  add column if not exists r_name          text check (r_name is null or char_length(r_name) <= 75),
  add column if not exists r_designation   text check (r_designation is null or char_length(r_designation) <= 20),
  add column if not exists r_pan           text check (r_pan is null or r_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  add column if not exists r_addr1         text check (r_addr1 is null or char_length(r_addr1) <= 25),
  add column if not exists r_addr2         text check (r_addr2 is null or char_length(r_addr2) <= 25),
  add column if not exists r_addr3         text check (r_addr3 is null or char_length(r_addr3) <= 25),
  add column if not exists r_district      text check (r_district is null or char_length(r_district) <= 25),
  add column if not exists r_state         text check (r_state is null or r_state ~ '^[0-9]{2}$'),
  add column if not exists r_pin           text check (r_pin is null or r_pin ~ '^[0-9]{6}$'),
  add column if not exists r_email         text check (r_email is null or r_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column if not exists r_phone         text check (r_phone is null or r_phone ~ '^[0-9]{10}$'),
  add column if not exists ain             text check (ain is null or ain ~ '^[0-9]{7}$');

-- PAN and TDS particulars of a customer or vendor (kept apart from fin.party, which another package owns).
create table if not exists fin.party_tax (
  org_id              uuid not null references core.organisation(id) on delete cascade,
  party_id            bigint primary key,
  pan                 text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  pan_status          text check (pan_status is null or pan_status in ('applied', 'invalid', 'not_available')),   -- used when there is no valid PAN
  gst_registration    text check (gst_registration is null or gst_registration in ('registered', 'unregistered', 'composition', 'sez', 'overseas')),
  tds_section         text,       -- usual section code for this vendor
  lower_cert_no       text check (lower_cert_no is null or lower_cert_no ~ '^[A-Za-z0-9]{10,15}$'),   -- certificate under section 395(1)
  lower_rate          numeric(7,4) check (lower_rate is null or lower_rate >= 0),
  lower_from          date,
  lower_to            date,
  lower_limit         numeric(15,2),
  no_deduction_until  date,       -- declaration under section 393(6): no tax to be deducted
  updated_at          timestamptz not null default now(),
  unique (org_id, party_id),
  foreign key (org_id, party_id) references fin.party (org_id, id) on delete cascade deferrable initially deferred
);

alter table fin.voucher_tax
  add column if not exists tds_apply      boolean not null default false,
  add column if not exists tds_section    text,
  add column if not exists tds_journal_id bigint;

create table if not exists fin.tds_challan (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  bsr_code     text not null check (bsr_code ~ '^[0-9]{7}$'),
  serial_no    text not null check (serial_no ~ '^[0-9]{1,5}$'),
  deposit_date date not null,
  tax          numeric(15,2) not null check (tax > 0 and tax = round(tax)),
  interest     numeric(15,2) not null default 0 check (interest >= 0 and interest = round(interest)),
  fee          numeric(15,2) not null default 0 check (fee >= 0 and fee = round(fee)),
  other        numeric(15,2) not null default 0 check (other >= 0 and other = round(other)),
  minor_head   text not null default '200' check (minor_head in ('200', '400')),
  journal_id   bigint,
  status       text not null default 'active' check (status in ('active', 'cancelled')),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (org_id, id)
);
create unique index if not exists tds_challan_key on fin.tds_challan (org_id, bsr_code, serial_no, deposit_date) where status = 'active';

create table if not exists fin.tds_deduction (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  party_id        bigint not null,
  section_code    text not null references fin.tds_section_ref (section_code),
  voucher_id      bigint,                 -- the bill it was deducted on
  journal_id      bigint,                 -- the journal that moved it to TDS payable
  credit_date     date not null,          -- date of payment or credit to the payee
  deduct_date     date not null,
  amount_paid     numeric(15,2) not null check (amount_paid > 0),
  tax_base        numeric(15,2) not null check (tax_base >= 0),   -- amount the rate was applied to (more than amount_paid when earlier payments are caught up)
  rate            numeric(7,4) not null check (rate >= 0),
  tds_amount      numeric(15,2) not null check (tds_amount >= 0 and tds_amount = round(tds_amount)),
  reason          text check (reason is null or reason ~ '^[A-Z]$'),
  cert_no         text,
  pan_used        text,
  note            text,
  status          text not null default 'deducted' check (status in ('deducted', 'cancelled')),
  challan_id      bigint,
  tax_year        smallint not null,      -- year in which the financial year starts (2026 = 2026-27)
  quarter         smallint not null check (quarter between 1 and 4),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, party_id) references fin.party (org_id, id) deferrable initially deferred,
  foreign key (org_id, challan_id) references fin.tds_challan (org_id, id) deferrable initially deferred
);
create unique index if not exists tds_deduction_voucher on fin.tds_deduction (voucher_id) where voucher_id is not null and status = 'deducted';
create index if not exists tds_deduction_period on fin.tds_deduction (org_id, tax_year, quarter);
create index if not exists tds_deduction_party on fin.tds_deduction (org_id, party_id, tax_year, section_code);

-- Tax a customer deducted from what they paid us (shown in their Form 16A and in our Form 26AS / AIS).
create table if not exists fin.tds_receivable (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  party_id      bigint not null,
  voucher_id    bigint,                    -- the invoice it settles part of
  journal_id    bigint,
  section       text check (section is null or char_length(section) <= 40),
  amount        numeric(15,2) not null check (amount > 0),
  deducted_on   date not null,
  tax_year      smallint not null,
  quarter       smallint not null check (quarter between 1 and 4),
  deductor_tan  text check (deductor_tan is null or deductor_tan ~ '^[A-Z]{4}[0-9]{5}[A-Z]$'),
  certificate_no text check (certificate_no is null or char_length(certificate_no) <= 40),
  matched_26as  boolean not null default false,
  matched_on    date,
  note          text check (note is null or char_length(note) <= 300),
  status        text not null default 'active' check (status in ('active', 'cancelled')),
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  foreign key (org_id, party_id) references fin.party (org_id, id) deferrable initially deferred
);
create index if not exists tds_receivable_org on fin.tds_receivable (org_id, tax_year, quarter);

-- ------------------------------------------------------------ small helpers
create or replace function fin.tds_ty(d date) returns smallint language sql immutable as $$
  select (case when extract(month from d) >= 4 then extract(year from d)::int else extract(year from d)::int - 1 end)::smallint
$$;
create or replace function fin.tds_quarter(d date) returns smallint language sql immutable as $$
  select (case when extract(month from d) between 4 and 6 then 1 when extract(month from d) between 7 and 9 then 2
               when extract(month from d) between 10 and 12 then 3 else 4 end)::smallint
$$;
create or replace function fin._acct_by_code(p_org uuid, p_code text) returns bigint language plpgsql stable security definer set search_path = '' as $$
declare v bigint;
begin
  select id into v from fin.account where org_id = p_org and code = p_code and not is_group and active;
  if v is null then raise exception 'Account % is missing: open Tax settings and run the tax setup', p_code; end if;
  return v;
end $$;
-- 'P' person and 'H' HUF read as individual or HUF; every other 4th letter is another kind of payee.
create or replace function fin._pan_ind(p_pan text) returns boolean language sql immutable as $$
  select coalesce(substr(p_pan, 4, 1) in ('P', 'H'), false)
$$;

-- ------------------------------------------------------------ what to deduct
-- Works out tax for a payment to one party: returns rate, tax (whole rupees), reason flag, and why. Writes nothing.
create or replace function fin._tds_calc(p_org uuid, p_party bigint, p_code text, p_date date, p_base numeric, p_exclude bigint default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  rr fin.tds_rate_ref; pt fin.party_tax; tp fin.tax_profile; v_code text := p_code; v_pan text; v_valid boolean;
  v_rate numeric; v_prior numeric; v_prior_untaxed numeric; v_cross boolean; v_taxbase numeric := p_base; v_reason text; v_cert text; v_tds numeric;
  v_why text := ''; v_ty smallint := fin.tds_ty(p_date);
begin
  select * into pt from fin.party_tax where org_id = p_org and party_id = p_party;
  v_pan := upper(coalesce(pt.pan, ''));
  v_valid := v_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$';
  if v_code in ('1023', '1024') then v_code := case when v_valid and fin._pan_ind(v_pan) then '1023' else '1024' end; end if;
  select * into rr from fin.tds_rate_ref where section_code = v_code and valid_from <= p_date and (valid_to is null or p_date <= valid_to)
   order by valid_from desc limit 1;
  if not found then raise exception 'No TDS rate is set for section code % on %', v_code, to_char(p_date, 'DD Mon YYYY'); end if;
  select * into tp from fin.tax_profile where org_id = p_org;
  if rr.min_prev_turnover is not null and coalesce(tp.prev_fy_turnover, 0) <= rr.min_prev_turnover then
    return jsonb_build_object('section_code', v_code, 'rate', 0, 'tds', 0, 'tax_base', 0, 'reason', null, 'why', 'Not applicable: the payer''s turnover in the year before is not above the limit', 'applies', false,
      'prior', 0, 'pan', nullif(v_pan, ''), 'rate_verified', rr.verified);
  end if;
  select coalesce(sum(amount_paid), 0), coalesce(sum(amount_paid) filter (where tds_amount = 0 and reason = 'Y'), 0) into v_prior, v_prior_untaxed
    from fin.tds_deduction where org_id = p_org and party_id = p_party and section_code = v_code and tax_year = v_ty and status = 'deducted'
     and voucher_id is distinct from p_exclude;
  v_cross := (rr.threshold_single is null and rr.threshold_year is null)
          or (rr.threshold_single is not null and p_base > rr.threshold_single)
          or (rr.threshold_year is not null and v_prior + p_base > rr.threshold_year);
  v_rate := rr.rate;
  if pt.no_deduction_until is not null and pt.no_deduction_until >= p_date then
    return jsonb_build_object('section_code', v_code, 'rate', 0, 'tds', 0, 'tax_base', 0, 'reason', 'B', 'why', 'No deduction: declaration under section 393(6) valid to ' || to_char(pt.no_deduction_until, 'DD Mon YYYY'), 'applies', true,
      'prior', v_prior, 'pan', nullif(v_pan, ''), 'rate_verified', rr.verified);
  end if;
  if not v_cross then
    return jsonb_build_object('section_code', v_code, 'rate', 0, 'tds', 0, 'tax_base', 0, 'reason', 'Y', 'why', 'Below the threshold: no tax yet (earlier payments Rs ' || v_prior || ')', 'applies', true,
      'prior', v_prior, 'pan', nullif(v_pan, ''), 'rate_verified', rr.verified);
  end if;
  if not v_valid then
    v_rate := greatest(rr.rate, rr.rate_no_pan); v_reason := 'C'; v_why := 'No valid PAN: higher rate (section 397(2)). ';
  elsif pt.lower_cert_no is not null and pt.lower_rate is not null and (pt.lower_from is null or pt.lower_from <= p_date) and (pt.lower_to is null or p_date <= pt.lower_to)
        and (pt.lower_limit is null or v_prior + p_base <= pt.lower_limit) then
    v_rate := pt.lower_rate; v_reason := 'A'; v_cert := pt.lower_cert_no; v_why := 'Lower deduction under certificate ' || pt.lower_cert_no || '. ';
  end if;
  v_taxbase := p_base + v_prior_untaxed;
  if v_prior_untaxed > 0 then v_why := v_why || 'Includes Rs ' || v_prior_untaxed || ' paid earlier below the threshold. '; end if;
  v_tds := round(v_taxbase * v_rate / 100);
  return jsonb_build_object('section_code', v_code, 'rate', v_rate, 'tds', v_tds, 'tax_base', v_taxbase, 'reason', v_reason, 'cert', v_cert,
    'why', v_why || 'Rate ' || v_rate || '% on Rs ' || v_taxbase, 'applies', true, 'prior', v_prior, 'pan', nullif(v_pan, ''), 'rate_verified', rr.verified);
end $$;

-- Preview for the screen (no writes).
create or replace function fin.tds_preview(p_org uuid, p_party bigint, p_code text, p_date date, p_base numeric) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not fin._tax_read(p_org) then raise exception 'Not allowed'; end if;
  return fin._tds_calc(p_org, p_party, p_code, p_date, p_base, null);
end $$;

-- Sections offered on a date, with their rates, for the pick list.
create or replace function fin.tds_sections(p_date date default null)
returns table (section_code text, name text, new_section text, old_section text, rate numeric, rate_no_pan numeric, threshold_single numeric, threshold_year numeric, verified boolean)
language sql stable security definer set search_path = '' as $$
  select s.section_code, s.name, s.new_section, s.old_section, r.rate, r.rate_no_pan, r.threshold_single, r.threshold_year, r.verified
  from fin.tds_section_ref s join lateral (select * from fin.tds_rate_ref x where x.section_code = s.section_code and x.valid_from <= coalesce(p_date, fin.today())
        and (x.valid_to is null or coalesce(p_date, fin.today()) <= x.valid_to) order by x.valid_from desc limit 1) r on true
  where s.section_code <> '1024' order by s.section_code
$$;

-- Deduct on a posted purchase bill: record it and move the tax from the vendor to TDS payable.
create or replace function fin._tds_deduct(p_voucher bigint, p_code text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v fin.voucher; s fin.settings; c jsonb; v_id bigint; v_j bigint; v_tds numeric; v_acc bigint; v_pan text;
begin
  select * into v from fin.voucher where id = p_voucher;
  select * into s from fin.settings where org_id = v.org_id;
  if p_code is null then raise exception 'Choose the TDS section'; end if;
  if coalesce(v.subtotal, 0) <= 0 then raise exception 'Nothing to deduct tax on'; end if;
  c := fin._tds_calc(v.org_id, v.party_id, p_code, v.date, v.subtotal, v.id);
  if not (c ->> 'applies')::boolean then return null; end if;
  v_tds := (c ->> 'tds')::numeric;
  select upper(pan) into v_pan from fin.party_tax where party_id = v.party_id;
  insert into fin.tds_deduction (org_id, party_id, section_code, voucher_id, credit_date, deduct_date, amount_paid, tax_base, rate, tds_amount, reason, cert_no,
                                 pan_used, note, tax_year, quarter)
  values (v.org_id, v.party_id, c ->> 'section_code', v.id, v.date, v.date, v.subtotal, (c ->> 'tax_base')::numeric, (c ->> 'rate')::numeric, v_tds,
          c ->> 'reason', c ->> 'cert', v_pan, left(c ->> 'why', 300), fin.tds_ty(v.date), fin.tds_quarter(v.date)) returning id into v_id;
  if v_tds > 0 then
    v_acc := fin._acct_by_code(v.org_id, '2120');
    v_j := fin._tax_journal(v.org_id, v.date, 'TDS deducted on ' || v.number, v.number,
      jsonb_build_array(jsonb_build_object('account', s.payable_account, 'party', v.party_id, 'dr', v_tds, 'memo', 'TDS ' || (c ->> 'section_code')),
                        jsonb_build_object('account', v_acc, 'cr', v_tds, 'memo', 'TDS payable')),
      jsonb_build_array(jsonb_build_object('id', v.id, 'amount', v_tds)));
    update fin.tds_deduction set journal_id = v_j where id = v_id;
  end if;
  return v_j;
end $$;

-- TDS on a payment that is not against a bill (an advance, an honorarium): deduct and record. The cash payment itself is a normal payment.
create or replace function fin.tds_deduct_payment(p_org uuid, p_party bigint, p_date date, p_code text, p_gross numeric, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s fin.settings; c jsonb; v_id bigint; v_j bigint; v_tds numeric; v_pan text; v_acc bigint;
begin
  if not fin.can_write(p_org) then raise exception 'Not allowed'; end if;
  if p_gross is null or p_gross <= 0 then raise exception 'Enter the amount paid'; end if;
  select * into s from fin.settings where org_id = p_org;
  if not exists (select 1 from fin.party where org_id = p_org and id = p_party) then raise exception 'Choose the person paid'; end if;
  c := fin._tds_calc(p_org, p_party, p_code, p_date, p_gross, null);
  if not (c ->> 'applies')::boolean then raise exception '%', c ->> 'why'; end if;
  v_tds := (c ->> 'tds')::numeric;
  select upper(pan) into v_pan from fin.party_tax where party_id = p_party;
  insert into fin.tds_deduction (org_id, party_id, section_code, credit_date, deduct_date, amount_paid, tax_base, rate, tds_amount, reason, cert_no, pan_used, note, tax_year, quarter)
  values (p_org, p_party, c ->> 'section_code', p_date, fin.today(), p_gross, (c ->> 'tax_base')::numeric, (c ->> 'rate')::numeric, v_tds, c ->> 'reason', c ->> 'cert', v_pan,
          left(coalesce(p_note, '') || ' ' || (c ->> 'why'), 300), fin.tds_ty(p_date), fin.tds_quarter(p_date)) returning id into v_id;
  if v_tds > 0 then
    v_acc := fin._acct_by_code(p_org, '2120');
    v_j := fin._tax_journal(p_org, p_date, 'TDS deducted on payment', null,
      jsonb_build_array(jsonb_build_object('account', s.payable_account, 'party', p_party, 'dr', v_tds, 'memo', 'TDS ' || (c ->> 'section_code')),
                        jsonb_build_object('account', v_acc, 'cr', v_tds, 'memo', 'TDS payable')));
    update fin.tds_deduction set journal_id = v_j where id = v_id;
  end if;
  return jsonb_build_object('id', v_id, 'tds', v_tds, 'why', c ->> 'why');
end $$;

-- Deposit: choose the deductions a challan pays, record its BSR code and serial, and the bank entry. Needs approval when the owner's
-- payment policy says so (returns the approval id and does nothing else; repeat once approved).
create or replace function fin.tds_record_challan(p_org uuid, p_bsr text, p_serial text, p_date date, p_bank bigint, p_tax numeric, p_interest numeric,
                                                  p_fee numeric, p_other numeric, p_deductions bigint[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sum numeric; v_n int; v_ap bigint; v_ch bigint; v_j bigint; v_pay bigint; v_int bigint; v_lines jsonb; v_total numeric; v_latest date;
begin
  if not fin.can_write(p_org) then raise exception 'Not allowed'; end if;
  if p_bsr !~ '^[0-9]{7}$' then raise exception 'The BSR code has 7 digits'; end if;
  if p_serial !~ '^[0-9]{1,5}$' then raise exception 'The challan serial number has up to 5 digits'; end if;
  p_interest := coalesce(p_interest, 0); p_fee := coalesce(p_fee, 0); p_other := coalesce(p_other, 0);
  if p_tax is null or p_tax <= 0 or p_tax <> round(p_tax) or p_interest <> round(p_interest) or p_fee <> round(p_fee) or p_other <> round(p_other) then
    raise exception 'Challan amounts are whole rupees';
  end if;
  if not exists (select 1 from fin.account where id = p_bank and org_id = p_org and account_type in ('bank', 'cash') and active) then raise exception 'Choose the bank account the tax was paid from'; end if;
  select coalesce(sum(tds_amount), 0), count(*), max(deduct_date) into v_sum, v_n, v_latest from fin.tds_deduction
   where org_id = p_org and id = any(p_deductions) and status = 'deducted' and challan_id is null and tds_amount > 0;
  if v_n <> coalesce(array_length(p_deductions, 1), 0) then raise exception 'Some of the chosen deductions are already on a challan or are not deducted'; end if;
  if v_n = 0 then raise exception 'Choose the deductions this challan pays'; end if;
  if v_sum > p_tax then raise exception 'The chosen deductions (Rs %) are more than the tax on the challan (Rs %)', v_sum, p_tax; end if;
  if p_date < v_latest then raise exception 'The challan date is before a deduction it pays'; end if;
  v_total := p_tax + p_interest + p_fee + p_other;
  v_ap := fin.approval_request(p_org, 'payment', 'tds-challan:' || p_bsr || '/' || p_serial || '/' || p_date, v_total, 'TDS challan ' || p_bsr || '/' || p_serial || ' Rs ' || v_total);
  if v_ap is not null then return jsonb_build_object('approval_id', v_ap); end if;
  v_pay := fin._acct_by_code(p_org, '2120'); v_int := fin._acct_by_code(p_org, '5920');
  v_lines := jsonb_build_array(jsonb_build_object('account', v_pay, 'dr', p_tax, 'memo', 'TDS deposited'));
  if p_interest + p_fee + p_other > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account', v_int, 'dr', p_interest + p_fee + p_other, 'memo', 'Interest, fee and penalty on TDS'));
  end if;
  v_lines := v_lines || jsonb_build_array(jsonb_build_object('account', p_bank, 'cr', v_total, 'memo', 'Challan ' || p_bsr || '/' || p_serial));
  v_j := fin._tax_journal(p_org, p_date, 'TDS challan ' || p_bsr || '/' || p_serial, p_bsr || '/' || p_serial, v_lines);
  insert into fin.tds_challan (org_id, bsr_code, serial_no, deposit_date, tax, interest, fee, other, journal_id)
  values (p_org, p_bsr, p_serial, p_date, p_tax, p_interest, p_fee, p_other, v_j) returning id into v_ch;
  update fin.tds_deduction set challan_id = v_ch where org_id = p_org and id = any(p_deductions);
  return jsonb_build_object('challan_id', v_ch, 'journal_id', v_j);
end $$;

create or replace function fin.tds_cancel_challan(p_challan bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c fin.tds_challan;
begin
  select * into c from fin.tds_challan where id = p_challan for update;
  if not found or not fin.can_write(c.org_id) then raise exception 'Not allowed'; end if;
  if c.status = 'cancelled' then raise exception 'Already cancelled'; end if;
  if c.journal_id is not null then perform fin.cancel_voucher(c.journal_id); end if;
  update fin.tds_deduction set challan_id = null where challan_id = c.id and org_id = c.org_id;
  update fin.tds_challan set status = 'cancelled' where id = c.id;
end $$;

-- Tax a customer deducted from their payment to us.
create or replace function fin.tds_receivable_record(p_org uuid, p_party bigint, p_invoice bigint, p_amount numeric, p_date date, p_section text,
                                                     p_tan text, p_cert text, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s fin.settings; v_j bigint; v_id bigint; v_acc bigint; v_due numeric; v_against jsonb := '[]'::jsonb;
begin
  if not fin.can_write(p_org) then raise exception 'Not allowed'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the tax deducted'; end if;
  select * into s from fin.settings where org_id = p_org;
  if p_invoice is not null then
    select fin.outstanding(v.id) into v_due from fin.voucher v where v.id = p_invoice and v.org_id = p_org and v.kind = 'sales_invoice' and v.party_id = p_party;
    if v_due is null then raise exception 'Choose a posted invoice of this customer'; end if;
    if p_amount > v_due then raise exception 'The tax is more than the Rs % still due on the invoice', v_due; end if;
    v_against := jsonb_build_array(jsonb_build_object('id', p_invoice, 'amount', p_amount));
  end if;
  v_acc := fin._acct_by_code(p_org, '1160');
  v_j := fin._tax_journal(p_org, p_date, 'TDS deducted by customer', null,
    jsonb_build_array(jsonb_build_object('account', v_acc, 'dr', p_amount, 'memo', 'TDS receivable'),
                      jsonb_build_object('account', s.receivable_account, 'party', p_party, 'cr', p_amount, 'memo', 'TDS deducted by customer')), v_against);
  insert into fin.tds_receivable (org_id, party_id, voucher_id, journal_id, section, amount, deducted_on, tax_year, quarter, deductor_tan, certificate_no, note)
  values (p_org, p_party, p_invoice, v_j, left(p_section, 40), p_amount, p_date, fin.tds_ty(p_date), fin.tds_quarter(p_date), nullif(p_tan, ''), nullif(p_cert, ''), left(p_note, 300))
  returning id into v_id;
  return v_id;
end $$;

create or replace function fin.tds_receivable_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r fin.tds_receivable;
begin
  select * into r from fin.tds_receivable where id = p_id for update;
  if not found or not fin.can_write(r.org_id) then raise exception 'Not allowed'; end if;
  if r.status = 'cancelled' then raise exception 'Already cancelled'; end if;
  if r.journal_id is not null then perform fin.cancel_voucher(r.journal_id); end if;
  update fin.tds_receivable set status = 'cancelled' where id = r.id;
end $$;

create or replace function fin.tds_receivable_match(p_id bigint, p_matched boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r fin.tds_receivable;
begin
  select * into r from fin.tds_receivable where id = p_id;
  if not found or not fin.can_write(r.org_id) then raise exception 'Not allowed'; end if;
  update fin.tds_receivable set matched_26as = p_matched, matched_on = case when p_matched then fin.today() end where id = p_id;
end $$;

-- ------------------------------------------------------------ saving a draft invoice, bill or note with its tax particulars
-- p_doc: {id?, kind, date, due_date, party_id, reference, narration, original_id, place_of_supply, reverse_charge, itc, invoice_type,
--         tds_apply, tds_section, items:[{description, account_id, qty, rate, tax_rate, hsn_sac, uqc, category, rcm_rate}]}
create or replace function fin.tax_save_document(p_org uuid, p_doc jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_kind text := p_doc ->> 'kind'; it jsonb; n int := 0; v_rc boolean := coalesce((p_doc ->> 'reverse_charge')::boolean, false);
begin
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  if v_kind not in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then raise exception 'Not an invoice, bill or note'; end if;
  if jsonb_array_length(coalesce(p_doc -> 'items', '[]'::jsonb)) = 0 then raise exception 'Add at least one line'; end if;
  if jsonb_array_length(p_doc -> 'items') > 200 then raise exception 'At most 200 lines'; end if;
  if v_rc and v_kind <> 'purchase_bill' then raise exception 'Reverse charge applies to purchase bills only'; end if;
  if coalesce((p_doc ->> 'tds_apply')::boolean, false) and v_kind <> 'purchase_bill' then raise exception 'TDS is deducted on purchase bills only'; end if;
  perform set_config('fin.tax_internal', '1', true);
  if (p_doc ->> 'id') is not null then
    v_id := (p_doc ->> 'id')::bigint;
    if not exists (select 1 from fin.voucher where id = v_id and org_id = p_org and kind = v_kind and status = 'draft') then raise exception 'Only a draft can be changed'; end if;
    update fin.voucher set date = (p_doc ->> 'date')::date, due_date = nullif(p_doc ->> 'due_date', '')::date, party_id = nullif(p_doc ->> 'party_id', '')::bigint,
           reference = nullif(p_doc ->> 'reference', ''), narration = nullif(p_doc ->> 'narration', ''), original_id = nullif(p_doc ->> 'original_id', '')::bigint
     where id = v_id;
    delete from fin.voucher_item where voucher_id = v_id;
    delete from fin.voucher_tax where voucher_id = v_id;
  else
    insert into fin.voucher (org_id, kind, date, due_date, party_id, reference, narration, original_id)
    values (p_org, v_kind, (p_doc ->> 'date')::date, nullif(p_doc ->> 'due_date', '')::date, nullif(p_doc ->> 'party_id', '')::bigint,
            nullif(p_doc ->> 'reference', ''), nullif(p_doc ->> 'narration', ''), nullif(p_doc ->> 'original_id', '')::bigint) returning id into v_id;
  end if;
  for it in select * from jsonb_array_elements(p_doc -> 'items') loop
    n := n + 1;
    insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate)
    values (p_org, v_id, n, it ->> 'description', (it ->> 'account_id')::bigint, coalesce((it ->> 'qty')::numeric, 1), (it ->> 'rate')::numeric, coalesce((it ->> 'tax_rate')::numeric, 0));
    insert into fin.voucher_item_tax (org_id, voucher_id, line_no, hsn_sac, uqc, category, rcm_rate)
    values (p_org, v_id, n, nullif(it ->> 'hsn_sac', ''), coalesce(nullif(it ->> 'uqc', ''), 'NOS'), coalesce(nullif(it ->> 'category', ''), 'taxable'), coalesce((it ->> 'rcm_rate')::numeric, 0));
  end loop;
  insert into fin.voucher_tax (org_id, voucher_id, place_of_supply, reverse_charge, itc, invoice_type, tds_apply, tds_section)
  values (p_org, v_id, nullif(p_doc ->> 'place_of_supply', ''), v_rc, nullif(p_doc ->> 'itc', ''), coalesce(nullif(p_doc ->> 'invoice_type', ''), 'regular'),
          coalesce((p_doc ->> 'tds_apply')::boolean, false), nullif(p_doc ->> 'tds_section', ''));
  perform set_config('fin.tax_internal', '', true);
  return v_id;
end $$;

-- ------------------------------------------------------------ posting and cancelling with the tax steps
create or replace function fin.post_with_tax(p_voucher bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v fin.voucher; vt fin.voucher_tax; ovt fin.voucher_tax; tp fin.tax_profile; s fin.settings; n text; v_itc text; v_exp bigint;
  v_lines jsonb := '[]'::jsonb; a record; v_j1 bigint; v_j2 bigint; v_j3 bigint; v_rt numeric; v_c numeric; v_i numeric; v_dr jsonb; v_cr jsonb;
begin
  select * into v from fin.voucher where id = p_voucher;
  if not found then raise exception 'Voucher not found'; end if;
  if not fin.can_write(v.org_id) then raise exception 'You cannot post in these books'; end if;
  if v.kind not in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then raise exception 'Use the normal post for this kind of voucher'; end if;
  n := fin.post_voucher(p_voucher);
  select * into v from fin.voucher where id = p_voucher;
  select * into vt from fin.voucher_tax where voucher_id = p_voucher;
  select * into tp from fin.tax_profile where org_id = v.org_id;
  select * into s from fin.settings where org_id = v.org_id;
  perform set_config('fin.tax_internal', '1', true);

  if v.kind in ('purchase_bill', 'debit_note') then
    if v.original_id is not null then select * into ovt from fin.voucher_tax where voucher_id = v.original_id; end if;
    v_itc := coalesce(vt.itc, ovt.itc, case when tp.org_id is not null then tp.itc_default else 'eligible' end);
    v_exp := tp.itc_ineligible_account;
    if v_itc = 'ineligible' and v_exp is null and tp.org_id is not null then raise exception 'Run the tax setup: the account for GST that is not claimed is missing'; end if;
    -- 1. input tax on an ineligible bill is a cost, not a credit
    if v_itc = 'ineligible' and v_exp is not null then
      for a in select g.account_id, sum(g.debit - g.credit) net from fin.gl_entry g
               where g.voucher_id = v.id and g.account_id in (s.input_cgst, s.input_sgst, s.input_igst) group by g.account_id having sum(g.debit - g.credit) <> 0 loop
        v_lines := v_lines || jsonb_build_array(
          jsonb_build_object('account', a.account_id, case when a.net > 0 then 'cr' else 'dr' end, abs(a.net), 'memo', 'GST not claimed'),
          jsonb_build_object('account', v_exp, case when a.net > 0 then 'dr' else 'cr' end, abs(a.net), 'memo', 'GST not claimed'));
      end loop;
      if jsonb_array_length(v_lines) > 0 then v_j1 := fin._tax_journal(v.org_id, v.date, 'GST not claimed as input credit on ' || n, n, v_lines); end if;
    end if;
    -- 2. reverse charge: we owe the tax; claim it as credit when eligible
    if v.kind = 'purchase_bill' and coalesce(vt.reverse_charge, false) then
      select coalesce(sum(round(i.amount * t.rcm_rate / 100, 2)), 0) into v_rt
        from fin.voucher_item i join fin.voucher_item_tax t on t.voucher_id = i.voucher_id and t.line_no = i.line_no where i.voucher_id = v.id and t.rcm_rate > 0;
      if v_rt > 0 then
        if coalesce(v.interstate, false) then
          v_dr := jsonb_build_array(jsonb_build_object('account', case when v_itc = 'eligible' then s.input_igst else v_exp end, 'dr', v_rt, 'memo', 'Reverse charge IGST'));
          v_cr := jsonb_build_array(jsonb_build_object('account', s.output_igst, 'cr', v_rt, 'memo', 'Reverse charge IGST payable'));
        else
          v_c := round(v_rt / 2, 2); v_i := v_rt - v_c;
          v_dr := jsonb_build_array(jsonb_build_object('account', case when v_itc = 'eligible' then s.input_cgst else v_exp end, 'dr', v_c, 'memo', 'Reverse charge CGST'),
                                    jsonb_build_object('account', case when v_itc = 'eligible' then s.input_sgst else v_exp end, 'dr', v_i, 'memo', 'Reverse charge SGST'));
          v_cr := jsonb_build_array(jsonb_build_object('account', s.output_cgst, 'cr', v_c, 'memo', 'Reverse charge CGST payable'),
                                    jsonb_build_object('account', s.output_sgst, 'cr', v_i, 'memo', 'Reverse charge SGST payable'));
        end if;
        if (case when coalesce(v.interstate, false) then s.output_igst else s.output_cgst end) is null
           or (v_itc <> 'eligible' and v_exp is null) then raise exception 'Choose the GST accounts in settings and run the tax setup'; end if;
        v_j2 := fin._tax_journal(v.org_id, v.date, 'Reverse charge GST on ' || n, n, v_dr || v_cr);
      end if;
    end if;
    -- 3. TDS
    if v.kind = 'purchase_bill' and coalesce(vt.tds_apply, false) then v_j3 := fin._tds_deduct(v.id, vt.tds_section); end if;
  end if;

  insert into fin.voucher_tax (org_id, voucher_id, itc, itc_journal_id, rcm_journal_id, tds_journal_id)
  values (v.org_id, v.id, v_itc, v_j1, v_j2, v_j3)
  on conflict (voucher_id) do update set itc = coalesce(fin.voucher_tax.itc, excluded.itc), itc_journal_id = excluded.itc_journal_id,
    rcm_journal_id = excluded.rcm_journal_id, tds_journal_id = excluded.tds_journal_id;
  perform set_config('fin.tax_internal', '', true);
  return n;
end $$;

create or replace function fin.cancel_with_tax(p_voucher bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v fin.voucher; vt fin.voucher_tax; d record; j bigint;
begin
  select * into v from fin.voucher where id = p_voucher for update;
  if not found or not fin.can_write(v.org_id) then raise exception 'Not allowed'; end if;
  select * into vt from fin.voucher_tax where voucher_id = p_voucher;
  for d in select * from fin.tds_deduction where voucher_id = p_voucher and status = 'deducted' loop
    if d.challan_id is not null then raise exception 'Tax deducted on this bill is already on a challan: cancel the challan first'; end if;
  end loop;
  foreach j in array array[vt.tds_journal_id, vt.rcm_journal_id, vt.itc_journal_id] loop
    if j is not null and exists (select 1 from fin.voucher where id = j and status = 'posted') then perform fin.cancel_voucher(j); end if;
  end loop;
  perform set_config('fin.tax_internal', '1', true);
  update fin.tds_deduction set status = 'cancelled' where voucher_id = p_voucher and status = 'deducted';
  perform set_config('fin.tax_internal', '', true);
  perform fin.cancel_voucher(p_voucher);
end $$;

-- ------------------------------------------------------------ reports
-- Deductee-wise register for a quarter (or the whole year when p_quarter is null).
create or replace function fin.tds_register(p_org uuid, p_ty int, p_quarter int default null)
returns table (id bigint, party_id bigint, party text, pan text, section_code text, credit_date date, amount_paid numeric, rate numeric, tds_amount numeric,
               reason text, challan_id bigint, bsr_code text, serial_no text, deposit_date date, quarter smallint, status text)
language sql stable security definer set search_path = '' as $$
  select d.id, d.party_id, p.name, d.pan_used, d.section_code, d.credit_date, d.amount_paid, d.rate, d.tds_amount, d.reason, d.challan_id, c.bsr_code, c.serial_no, c.deposit_date, d.quarter, d.status
  from fin.tds_deduction d join fin.party p on p.id = d.party_id left join fin.tds_challan c on c.id = d.challan_id
  where d.org_id = p_org and d.tax_year = p_ty and (p_quarter is null or d.quarter = p_quarter) and d.status = 'deducted' and fin._tax_read(p_org)
  order by d.credit_date, d.id
$$;

-- Late deposit interest (and late deduction) as a report; the amounts are estimates for the customer's CA, not a tax computation.
create or replace function fin.tds_interest_report(p_org uuid, p_ty int)
returns table (id bigint, party text, deduct_date date, tds_amount numeric, due_date date, deposit_date date, months int, interest numeric, deposited boolean)
language sql stable security definer set search_path = '' as $$
  with prm as (select coalesce(fin.tax_param_at('tds_deposit_day', make_date(p_ty, 4, 1)), 7) dd, coalesce(fin.tax_param_at('tds_interest_late_deposit', make_date(p_ty, 4, 1)), 1.5) ir),
  x as (
    select d.id, p.name party, d.deduct_date, d.tds_amount, c.deposit_date,
           case when extract(month from d.deduct_date) = 3 then make_date(extract(year from d.deduct_date)::int, 4, 30)
                else (date_trunc('month', d.deduct_date) + interval '1 month' + ((select dd from prm) - 1) * interval '1 day')::date end due
    from fin.tds_deduction d join fin.party p on p.id = d.party_id left join fin.tds_challan c on c.id = d.challan_id and c.status = 'active'
    where d.org_id = p_org and d.tax_year = p_ty and d.status = 'deducted' and d.tds_amount > 0 and fin._tax_read(p_org))
  select x.id, x.party, x.deduct_date, x.tds_amount, x.due, x.deposit_date,
         case when coalesce(x.deposit_date, fin.today()) > x.due then
           greatest(1, (extract(year from coalesce(x.deposit_date, fin.today()))::int - extract(year from x.deduct_date)::int) * 12
                     + (extract(month from coalesce(x.deposit_date, fin.today()))::int - extract(month from x.deduct_date)::int)
                     + (case when extract(day from coalesce(x.deposit_date, fin.today())) > extract(day from x.deduct_date) then 1 else 0 end)) else 0 end,
         case when coalesce(x.deposit_date, fin.today()) > x.due then
           round(x.tds_amount * (select ir from prm) / 100 * greatest(1, (extract(year from coalesce(x.deposit_date, fin.today()))::int - extract(year from x.deduct_date)::int) * 12
                     + (extract(month from coalesce(x.deposit_date, fin.today()))::int - extract(month from x.deduct_date)::int)
                     + (case when extract(day from coalesce(x.deposit_date, fin.today())) > extract(day from x.deduct_date) then 1 else 0 end)), 2) else 0 end,
         x.deposit_date is not null
  from x order by x.deduct_date, x.id
$$;

-- Data for a payee's TDS statement (a draft for the customer to hand over; the official certificate is downloaded from TRACES
-- after the return is processed). The form number of the certificate under the 2025 Act is on the CA checklist.
create or replace function fin.tds_certificate_data(p_org uuid, p_ty int, p_party bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare tp fin.tax_profile; v_party record; v_rows jsonb;
begin
  if not fin._tax_read(p_org) then raise exception 'Not allowed'; end if;
  select * into tp from fin.tax_profile where org_id = p_org;
  select p.name, p.address, pt.pan into v_party from fin.party p left join fin.party_tax pt on pt.party_id = p.id where p.id = p_party and p.org_id = p_org;
  select coalesce(jsonb_agg(jsonb_build_object('quarter', d.quarter, 'section_code', d.section_code, 'credit_date', d.credit_date, 'amount_paid', d.amount_paid,
           'rate', d.rate, 'tds', d.tds_amount, 'bsr', c.bsr_code, 'serial', c.serial_no, 'deposit_date', c.deposit_date) order by d.credit_date, d.id), '[]'::jsonb) into v_rows
    from fin.tds_deduction d left join fin.tds_challan c on c.id = d.challan_id and c.status = 'active'
   where d.org_id = p_org and d.tax_year = p_ty and d.party_id = p_party and d.status = 'deducted' and d.tds_amount > 0;
  return jsonb_build_object('deductor', jsonb_build_object('name', coalesce(tp.deductor_name, (select legal_name from fin.settings where org_id = p_org)), 'tan', tp.tan, 'pan', tp.pan),
    'deductee', jsonb_build_object('name', v_party.name, 'pan', v_party.pan, 'address', v_party.address), 'tax_year', p_ty, 'rows', v_rows);
end $$;

-- ------------------------------------------------------------ Form 140 data file
create or replace function fin._f140_rec(p_n int, p_set jsonb) returns text language plpgsql immutable as $$
declare a text[] := array_fill(''::text, array[p_n]); k text;
begin
  for k in select jsonb_object_keys(p_set) loop a[k::int] := coalesce(replace(replace(p_set ->> k, '^', ' '), E'\n', ' '), ''); end loop;
  return array_to_string(a, '^');
end $$;

create or replace function fin._f140_amt(n numeric) returns text language sql immutable as $$ select to_char(coalesce(n, 0), 'FM999999999990.00') $$;
create or replace function fin._f140_date(d date) returns text language sql immutable as $$ select to_char(d, 'DDMMYYYY') $$;

-- Returns {ok, errors[], warnings[], file, counts{}, filename}. The file is built only when there are no errors.
create or replace function fin.tds_form140(p_org uuid, p_ty int, p_quarter int, p_prev_token text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  tp fin.tax_profile; s fin.settings; v_err text[] := '{}'; v_warn text[] := '{}'; v_q1 date; v_q2 date; v_lines text[] := '{}'; v_ln int := 0;
  v_name text; v_dstate text; v_rstate text; v_ch record; v_d record; v_rec int; v_cn int := 0; v_dn int := 0; v_total numeric := 0;
  v_nil boolean := false; v_rows int; v_zero int; v_skip int := 0; v_first bigint; v_file text; v_pan text; v_dsum numeric; v_dcnt int;
  v_challans int; v_ay text; v_ty text; v_nrow int; v_unfiled int;
begin
  if not fin._tax_read(p_org) then raise exception 'Not allowed'; end if;
  if p_quarter not between 1 and 4 then raise exception 'Choose a quarter'; end if;
  v_q1 := case p_quarter when 1 then make_date(p_ty, 4, 1) when 2 then make_date(p_ty, 7, 1) when 3 then make_date(p_ty, 10, 1) else make_date(p_ty + 1, 1, 1) end;
  v_q2 := (v_q1 + interval '3 months')::date - 1;
  if v_q1 < date '2026-04-01' then
    return jsonb_build_object('ok', false, 'errors', jsonb_build_array('Form 140 is for tax year 2026-27 onwards (from 1 April 2026). Earlier quarters are filed in the old Form 26Q, which Eternity does not produce.'), 'warnings', '[]'::jsonb);
  end if;
  select * into tp from fin.tax_profile where org_id = p_org;
  select * into s from fin.settings where org_id = p_org;
  if tp.org_id is null then v_err := array_append(v_err, 'Fill in the deductor details under TDS settings first.'); end if;
  v_name := coalesce(tp.deductor_name, left(s.legal_name, 75));
  v_dstate := (select tds_code from fin.state_ref where gst_code = coalesce(tp.d_state, s.state_code));
  v_rstate := (select tds_code from fin.state_ref where gst_code = coalesce(tp.r_state, tp.d_state, s.state_code));
  if tp.tan is null then v_err := array_append(v_err, 'TAN is missing.'); end if;
  if tp.pan is null then v_err := array_append(v_err, 'The deductor''s PAN is missing.'); end if;
  if tp.deductor_type is null then v_err := array_append(v_err, 'Choose the deductor type (for example trust, company, society).'); end if;
  if v_name is null then v_err := array_append(v_err, 'The deductor''s name is missing.'); end if;
  if tp.d_addr1 is null then v_err := array_append(v_err, 'The deductor''s address line 1 is missing.'); end if;
  if v_dstate is null then v_err := array_append(v_err, 'The deductor''s state is missing.'); end if;
  if tp.d_pin is null then v_err := array_append(v_err, 'The deductor''s PIN code is missing.'); end if;
  if tp.d_email is null then v_err := array_append(v_err, 'The deductor''s email is missing.'); end if;
  if tp.d_phone is null then v_err := array_append(v_err, 'The deductor''s 10-digit phone number is missing.'); end if;
  if tp.r_name is null then v_err := array_append(v_err, 'The name of the person responsible for deduction is missing.'); end if;
  if tp.r_designation is null then v_err := array_append(v_err, 'The designation of the person responsible is missing.'); end if;
  if tp.r_pan is null then v_err := array_append(v_err, 'The PAN of the person responsible is missing.'); end if;
  if tp.r_addr1 is null then v_err := array_append(v_err, 'The address of the person responsible is missing.'); end if;
  if tp.r_pin is null then v_err := array_append(v_err, 'The PIN code of the person responsible is missing.'); end if;
  if tp.r_email is null then v_err := array_append(v_err, 'The email of the person responsible is missing.'); end if;
  if tp.r_phone is null then v_err := array_append(v_err, 'The phone number of the person responsible is missing.'); end if;
  if p_prev_token is not null and p_prev_token !~ '^[0-9]{15}$' then v_err := array_append(v_err, 'The token number of the earlier statement has 15 digits.'); end if;
  if p_quarter > 1 and p_prev_token is null then v_warn := array_append(v_warn, 'No token number of an earlier regular statement was given: the file says no regular statement was filed for an earlier period.'); end if;

  create temp table if not exists _f140 (id bigint, challan_id bigint, party text, pan text, code text, cdate date, ddate date, paid numeric, tds numeric, rate numeric,
                                          reason text, cert text) on commit drop;
  delete from pg_temp._f140 where true;
  insert into pg_temp._f140
    select d.id, d.challan_id, left(p.name, 75), d.pan_used, d.section_code, d.credit_date, d.deduct_date, d.amount_paid, d.tds_amount, d.rate, d.reason, d.cert_no
    from fin.tds_deduction d join fin.party p on p.id = d.party_id left join fin.tds_challan c on c.id = d.challan_id and c.status = 'active'
    where d.org_id = p_org and d.tax_year = p_ty and d.quarter = p_quarter and d.status = 'deducted' and (d.challan_id is null or c.id is not null);
  -- zero-tax rows are reported only with a reason code the return accepts for that section
  select count(*) into v_skip from pg_temp._f140 f where f.tds = 0 and not exists (select 1 from fin.tds_flag_ref r where r.section_code = f.code and r.flag = f.reason);
  delete from pg_temp._f140 f where f.tds = 0 and not exists (select 1 from fin.tds_flag_ref r where r.section_code = f.code and r.flag = f.reason);
  if v_skip > 0 then v_warn := array_append(v_warn, (v_skip || ' payment(s) below the threshold were left out because the return has no "below threshold" code for that section.')); end if;
  select count(*) into v_unfiled from pg_temp._f140 where tds > 0 and challan_id is null;
  if v_unfiled > 0 then v_err := array_append(v_err, (v_unfiled || ' deduction(s) have no challan: record the deposit first.')); end if;
  if exists (select 1 from pg_temp._f140 where tds > 0 and reason is not null and not exists (select 1 from fin.tds_flag_ref r where r.section_code = code and r.flag = reason)) then
    v_err := array_append(v_err, 'A deduction carries a reason code that is not accepted for its section.');
  end if;
  if exists (select 1 from pg_temp._f140 f join fin.tds_challan c on c.id = f.challan_id where c.deposit_date < f.ddate) then v_err := array_append(v_err, 'A challan is dated before a deduction it pays.'); end if;
  select count(*) into v_rows from pg_temp._f140;
  if v_rows = 0 then v_err := array_append(v_err, 'There are no deductions in this quarter: a statement needs at least one deductee record.'); end if;
  select count(*) into v_zero from pg_temp._f140 where tds = 0;
  select count(distinct challan_id) into v_challans from pg_temp._f140 where challan_id is not null;
  if v_challans = 0 and v_rows > 0 then v_nil := true; end if;
  if exists (select 1 from pg_temp._f140 where (pan is null or pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$') and code in ('1058','1059','1060','1061','1037','1038')) then
    v_err := array_append(v_err, 'A valid PAN is required for winnings and virtual digital asset payments.');
  end if;
  if array_length(v_err, 1) > 0 then
    return jsonb_build_object('ok', false, 'errors', to_jsonb(v_err), 'warnings', to_jsonb(v_warn));
  end if;

  v_ay := (p_ty + 1)::text || lpad(((p_ty + 2) % 100)::text, 2, '0');
  v_ty := p_ty::text || lpad(((p_ty + 1) % 100)::text, 2, '0');
  select coalesce(sum(c.tax + c.interest + c.fee + c.other), 0) into v_total from fin.tds_challan c where c.id in (select challan_id from pg_temp._f140 where challan_id is not null);
  -- file header (18 fields)
  v_ln := 1;
  v_lines := v_lines || fin._f140_rec(18, jsonb_build_object('1', v_ln, '2', 'FH', '3', 'NS1', '4', 'R', '5', fin._f140_date(fin.today()), '6', 1, '7', 'D', '8', tp.tan, '9', 1, '10', 'Eternity Finance'));
  -- batch header (72 fields)
  v_ln := 2;
  v_lines := v_lines || fin._f140_rec(72, jsonb_build_object(
    '1', v_ln, '2', 'BH', '3', 1, '4', case when v_nil then 1 else v_challans end, '5', '140', '9', coalesce(p_prev_token, ''), '13', tp.tan, '15', tp.pan, '16', v_ay, '17', v_ty,
    '18', 'Q' || p_quarter, '19', left(v_name, 75), '20', 'INDIA', '21', tp.d_addr1, '23', coalesce(tp.d_addr2, ''), '24', coalesce(tp.d_addr3, ''), '25', coalesce(tp.d_district, ''),
    '26', v_dstate, '27', tp.d_pin, '28', tp.d_email, '29', '91', '30', tp.d_phone, '32', tp.deductor_type, '33', tp.r_name, '34', tp.r_designation,
    '35', tp.r_addr1, '37', coalesce(tp.r_addr2, ''), '38', coalesce(tp.r_addr3, ''), '39', coalesce(tp.r_district, ''), '40', v_rstate, '41', tp.r_pin, '42', tp.r_email,
    '43', 'INDIA', '44', '91', '45', tp.r_phone, '47', fin._f140_amt(v_total), '52', case when p_prev_token is not null then 'Y' else 'N' end, '59', tp.r_pan,
    '68', coalesce(tp.ain, ''), '69', coalesce(s.gstin, '')));
  v_ln := 2;
  if v_nil then
    -- no tax deposited this quarter: one nil challan, dated the last day of the quarter, carrying the zero-tax deductee rows
    v_cn := 1; v_ln := v_ln + 1;
    v_lines := v_lines || fin._f140_rec(30, jsonb_build_object('1', v_ln, '2', 'CD', '3', 1, '4', 1, '5', v_rows, '6', 'Y', '8', fin._f140_amt(0), '9', fin._f140_amt(0), '10', fin._f140_amt(0),
      '11', fin._f140_amt(0), '12', fin._f140_amt(0), '19', fin._f140_date(v_q2), '21', fin._f140_amt(0), '22', fin._f140_amt(0), '24', fin._f140_amt(0), '25', fin._f140_amt(0)));
    for v_d in select * from pg_temp._f140 order by cdate, id loop
      v_dn := v_dn + 1; v_ln := v_ln + 1;
      v_lines := v_lines || fin._f140_rec(45, jsonb_build_object('1', v_ln, '2', 'DD', '3', 1, '4', v_dn, '5', 1, '6', 'O',
        '8', coalesce(v_d.pan, 'PANNOTAVBL'), '9', v_d.party, '15', v_d.code, '18', 'Y', '19', fin._f140_date(v_d.cdate), '20', fin._f140_amt(v_d.paid),
        '24', fin._f140_amt(0), '25', fin._f140_amt(0), '28', '0.0000', '32', coalesce(v_d.reason, ''), '33', coalesce(v_d.cert, '')));
    end loop;
  else
    select min(challan_id) into v_first from pg_temp._f140 where challan_id is not null;
    for v_ch in select c.*, row_number() over (order by c.deposit_date, c.id) rn from fin.tds_challan c where c.id in (select challan_id from pg_temp._f140 where challan_id is not null) order by c.deposit_date, c.id loop
      v_cn := v_cn + 1; v_ln := v_ln + 1;
      select count(*) + (case when v_ch.id = v_first then v_zero else 0 end), coalesce(sum(tds), 0) into v_dcnt, v_dsum from pg_temp._f140 where challan_id = v_ch.id;
      v_lines := v_lines || fin._f140_rec(30, jsonb_build_object('1', v_ln, '2', 'CD', '3', 1, '4', v_cn, '5', v_dcnt, '6', 'N', '8', fin._f140_amt(v_ch.tax),
        '9', fin._f140_amt(v_ch.interest), '10', fin._f140_amt(v_ch.fee), '11', fin._f140_amt(v_ch.other),
        '12', fin._f140_amt(v_ch.tax + v_ch.interest + v_ch.fee + v_ch.other), '13', 'C', '15', v_ch.bsr_code, '17', v_ch.serial_no, '19', fin._f140_date(v_ch.deposit_date),
        '21', fin._f140_amt(v_dsum), '22', fin._f140_amt(v_dsum), '23', v_ch.minor_head, '24', fin._f140_amt(v_ch.interest), '25', fin._f140_amt(v_ch.other)));
      for v_d in select * from pg_temp._f140 where challan_id = v_ch.id or (challan_id is null and v_ch.id = v_first) order by cdate, id loop
        v_dn := v_dn + 1; v_ln := v_ln + 1;
        v_lines := v_lines || fin._f140_rec(45, jsonb_build_object('1', v_ln, '2', 'DD', '3', 1, '4', v_dn, '5', v_cn, '6', 'O',
          '8', coalesce(v_d.pan, 'PANNOTAVBL'), '9', v_d.party, '15', v_d.code, '18', 'Y', '19', fin._f140_date(v_d.cdate), '20', fin._f140_amt(v_d.paid),
          '24', fin._f140_amt(v_d.tds), '25', fin._f140_amt(v_d.tds), '27', case when v_d.tds > 0 then fin._f140_date(v_d.ddate) else '' end,
          '28', to_char(v_d.rate, 'FM990.0000'), '32', coalesce(v_d.reason, ''), '33', coalesce(v_d.cert, '')));
      end loop;
    end loop;
  end if;
  v_file := array_to_string(v_lines, E'\r\n') || E'\r\n';
  perform fin.audit_event(p_org, 'export', 'exported', 'form140', p_ty || '-Q' || p_quarter, 'Form 140 data file Q' || p_quarter || ' ' || v_ty, null);
  return jsonb_build_object('ok', true, 'errors', '[]'::jsonb, 'warnings', to_jsonb(v_warn), 'file', v_file, 'filename', 'Form140_' || tp.tan || '_' || v_ty || '_Q' || p_quarter || '.txt',
    'counts', jsonb_build_object('challans', v_cn, 'deductees', v_dn, 'tax', v_total, 'lines', v_ln));
end $$;

-- ------------------------------------------------------------ row security
alter table fin.party_tax      enable row level security;
alter table fin.tds_challan    enable row level security;
alter table fin.tds_deduction  enable row level security;
alter table fin.tds_receivable enable row level security;
do $$
declare t text;
begin
  foreach t in array array['party_tax', 'tds_challan', 'tds_deduction', 'tds_receivable'] loop
    execute format('drop policy if exists %1$s_read on fin.%1$s', t);
    execute format('create policy %1$s_read on fin.%1$s for select to authenticated using (fin._tax_read(org_id))', t);
  end loop;
end $$;
drop policy if exists party_tax_write on fin.party_tax;
create policy party_tax_write on fin.party_tax for all to authenticated using (fin.can_write(org_id)) with check (fin.can_write(org_id));
-- deductions, challans and receivables are written only by the functions above
revoke insert, update, delete on fin.tds_challan, fin.tds_deduction, fin.tds_receivable from authenticated;
-- the TDS particulars on a draft are written with the document by fin.tax_save_document
-- the profile's TDS fields are saved by fin.tds_profile_save

create or replace function fin.tds_profile_save(p_org uuid, p_p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only a finance head can change tax settings'; end if;
  insert into fin.tax_profile (org_id) values (p_org) on conflict (org_id) do nothing;
  update fin.tax_profile set
    tan = nullif(upper(p_p ->> 'tan'), ''), pan = nullif(upper(p_p ->> 'pan'), ''), deductor_type = nullif(p_p ->> 'deductor_type', ''),
    deductor_name = nullif(p_p ->> 'deductor_name', ''), d_addr1 = nullif(p_p ->> 'd_addr1', ''), d_addr2 = nullif(p_p ->> 'd_addr2', ''), d_addr3 = nullif(p_p ->> 'd_addr3', ''),
    d_district = nullif(p_p ->> 'd_district', ''), d_state = nullif(p_p ->> 'd_state', ''), d_pin = nullif(p_p ->> 'd_pin', ''), d_email = nullif(p_p ->> 'd_email', ''),
    d_phone = nullif(p_p ->> 'd_phone', ''), r_name = nullif(p_p ->> 'r_name', ''), r_designation = nullif(p_p ->> 'r_designation', ''), r_pan = nullif(upper(p_p ->> 'r_pan'), ''),
    r_addr1 = nullif(p_p ->> 'r_addr1', ''), r_addr2 = nullif(p_p ->> 'r_addr2', ''), r_addr3 = nullif(p_p ->> 'r_addr3', ''), r_district = nullif(p_p ->> 'r_district', ''),
    r_state = nullif(p_p ->> 'r_state', ''), r_pin = nullif(p_p ->> 'r_pin', ''), r_email = nullif(p_p ->> 'r_email', ''), r_phone = nullif(p_p ->> 'r_phone', ''),
    ain = nullif(p_p ->> 'ain', ''), updated_at = now()
  where org_id = p_org;
end $$;

-- ------------------------------------------------------------ grants
revoke execute on function fin._acct_by_code(uuid, text), fin._pan_ind(text), fin._tds_calc(uuid, bigint, text, date, numeric, bigint), fin._tds_deduct(bigint, text),
  fin._f140_rec(int, jsonb), fin._f140_amt(numeric), fin._f140_date(date) from public, anon, authenticated;
revoke execute on function fin.tds_ty(date), fin.tds_quarter(date), fin.tds_preview(uuid, bigint, text, date, numeric), fin.tds_sections(date),
  fin.tds_deduct_payment(uuid, bigint, date, text, numeric, text), fin.tds_record_challan(uuid, text, text, date, bigint, numeric, numeric, numeric, numeric, bigint[]),
  fin.tds_cancel_challan(bigint), fin.tds_receivable_record(uuid, bigint, bigint, numeric, date, text, text, text, text), fin.tds_receivable_cancel(bigint),
  fin.tds_receivable_match(bigint, boolean), fin.tax_save_document(uuid, jsonb), fin.post_with_tax(bigint), fin.cancel_with_tax(bigint),
  fin.tds_register(uuid, int, int), fin.tds_interest_report(uuid, int), fin.tds_certificate_data(uuid, int, bigint), fin.tds_form140(uuid, int, int, text),
  fin.tds_profile_save(uuid, jsonb) from public, anon;
grant execute on function fin.tds_ty(date), fin.tds_quarter(date), fin.tds_preview(uuid, bigint, text, date, numeric), fin.tds_sections(date),
  fin.tds_deduct_payment(uuid, bigint, date, text, numeric, text), fin.tds_record_challan(uuid, text, text, date, bigint, numeric, numeric, numeric, numeric, bigint[]),
  fin.tds_cancel_challan(bigint), fin.tds_receivable_record(uuid, bigint, bigint, numeric, date, text, text, text, text), fin.tds_receivable_cancel(bigint),
  fin.tds_receivable_match(bigint, boolean), fin.tax_save_document(uuid, jsonb), fin.post_with_tax(bigint), fin.cancel_with_tax(bigint),
  fin.tds_register(uuid, int, int), fin.tds_interest_report(uuid, int), fin.tds_certificate_data(uuid, int, bigint), fin.tds_form140(uuid, int, int, text),
  fin.tds_profile_save(uuid, jsonb) to authenticated, service_role;
grant select on fin.tds_section_ref, fin.tds_flag_ref, fin.tds_flag_meaning, fin.tds_rate_ref to authenticated;
grant select on fin.tds_challan, fin.tds_deduction, fin.tds_receivable to authenticated;
grant select, insert, update, delete on fin.party_tax to authenticated;
grant all on fin.tds_section_ref, fin.tds_flag_ref, fin.tds_flag_meaning, fin.tds_rate_ref, fin.party_tax, fin.tds_challan, fin.tds_deduction, fin.tds_receivable to service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
