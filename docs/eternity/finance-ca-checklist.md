# Eternity Finance: questions for a CA (tax package E: GST, TDS)

Every rate, threshold and form detail below is stored as dated data (tables `fin.gst_rate_ref`, `fin.tax_param`, `fin.tds_rate_ref`, `fin.tds_section_ref`), marked "verified = false" until a CA signs it off. Eternity never files a return; it prepares files for the customer or their CA.

## GST

1. Exempt education services: Notification 12/2017-Central Tax (Rate), entry 66, with "educational institution" as defined in para 2(y). Confirm the current consolidated wording and which of our fee heads are inside it (tuition, admission, exam, transport of students, hostel and mess, uniform, books, coaching beyond the curriculum). Anything outside is a taxable supply. Source used: gstcouncil.gov.in "GST Education Services" flyer.
2. Input tax credit: we default to "not claimed" for an institution whose supplies are all exempt (section 17(2) CGST Act), and move the GST on bills to an expense account. For institutions with some taxable income (hall hire, coaching, rent) the proportionate reversal under rules 42 and 43 is NOT calculated: the 3B "reversal" amounts are typed in by the accountant. Confirm the approach and whether we should compute rule 42/43.
3. Reverse charge: only a per-line "RCM GST %" is held; there is no list of notified services (legal services, GTA, sponsorship, director fees, rent from an unregistered landlord under 9/2024-CT(Rate) and others). Confirm the list we should prompt for, and the ITC treatment of each.
4. Rate changes of 22 September 2025 (12% and 28% withdrawn, 40% added): confirm the dates and that old documents keep their rates. Rate list is in `fin.gst_rate_ref`.
5. GSTR-1 and GSTR-3B JSON: key names were taken from third-party API documentation, not the portal schema. Please validate a generated file in the GST offline tool, and confirm: the HSN table split into hsn_b2b and hsn_b2c, the `nil` table keys, `doc_issue`, credit notes in cdnr and cdnur, the 3B inter_sup, itc_elg and intr_ltfee blocks, and what we should put in `gt` and `cur_gt` (we use the highest turnover entered and the year's outward value).
6. B2C large invoice limit: Rs 1 lakh from 1 August 2024 (stored, unverified notification number). HSN digits: 4 up to Rs 5 crore, 6 above (unverified).
7. E-invoice: only flagged at Rs 5 crore (Notification 10/2023-CT). Are entirely exempt supplies (school fees) outside e-invoicing? Are educational institutions otherwise excluded?
8. Place of supply rules we apply: sales go inter-state when our state differs from the place of supply (customer's state unless stated); bills when the vendor's state differs from the place of supply (our state unless stated); exports and SEZ as IGST. Credit and debit notes follow the original invoice. Confirm.
9. Composition scheme and unregistered institutions: only recorded, not handled (no bill of supply, no CMP-08).
10. ITC register and GSTR-2B matching are not built.

## TDS

1. Income-tax Act 2025, section 393: the Protean file format lists the table serial numbers and four-digit codes (1006, 1008, 1009, 1020 to 1024, 1026 to 1028, 1031 and others) and these are used as is. Rates and thresholds were NOT available from a primary source: please confirm each row of `fin.tds_rate_ref`: 
   - commission or brokerage 2%, Rs 20,000 a year; rent of machinery 2% and of land, building, furniture 10%, Rs 6 lakh a year; interest 10%, Rs 1 lakh (senior citizens) and Rs 10,000 (others, non-bank); contractor 1% individual or HUF and 2% others, Rs 30,000 a payment or Rs 1 lakh a year; technical fees 2% and professional fees 10%, Rs 50,000 a year; director fees 10%, no limit; purchase of goods 0.1% over Rs 50 lakh, payer turnover above Rs 10 crore.
   - Threshold basis: "per payment" and "per year" tests are both applied for contractors; once crossed, tax is caught up on earlier untaxed payments. Is that right?
   - Tax base: bill value without GST when GST is shown separately (CBDT circular 23/2017). Confirm for the 2025 Act.
2. Higher rate without PAN: the Protean sheet's flag C cites section 397(2). We apply the greater of the section rate and 20% (5% for purchase of goods), as under the old 206AA. Confirm the rates. The old 206AB (non-filers) was dropped; confirm nothing replaces it.
3. Lower-deduction certificate (section 395(1)) and no-deduction declaration (section 393(6)): we apply the certificate's rate to a whole payment only while the year's total stays within its limit; beyond the limit the normal rate applies to everything. Confirm. The declaration is applied for the sections the return accepts it for? We store flag B but only the sections in Annexure 6 are accepted in the file; others are left out of the file with a warning.
4. Rounding: tax is rounded to the nearest rupee. Confirm for the 2025 Act.
5. Deposit due date: 7th of the next month, 30 April for March (government deductors differ). Late-deposit interest 1.5% a month or part from the date of deduction, late-deduction interest 1%: shown as an estimate; the new Act sections are not confirmed.
6. Catch-up payments: when a payment crosses the threshold, the deductee row carries the amount paid in that payment but tax on the whole accumulated amount, so tax is not equal to rate times amount paid on that row. Does the validation utility accept it, or must the earlier payments be reported again?
7. Below-threshold payments are reported with flag Y only for sections where Annexure 6 allows Y (not rent). Payments that are not reportable are left out with a warning. Zero-tax rows are attached to the first challan of the quarter; if there is no challan the file carries a nil challan dated the last day of the quarter. Please check with a real validation run.
8. Form 140 file (Protean "File Format for Form Number 140 Q1 to Q4, Version 1.2", RPU and FVU 1.2): built from the published sheet, record lengths FH 18, BH 72, CD 30, DD 45 fields, carriage return and line feed. Not yet run through the real FVU: someone with a TAN must validate one real quarter (with the .csi file). Open points: "Whether total tax deducted has been deposited" is always Y; the "regular statement filed for earlier period" flag follows whether an earlier token number is typed in; corrections and TDS-on-property or non-resident forms (141, 143, 144) are not produced.
9. The form number and layout of the payee certificate (Form 16A equivalent under the 2025 Act) is not confirmed; we only print a summary for the payee, and say the certificate comes from TRACES.
10. Minor head 200 (TDS payable by taxpayer) is the only one offered; 400 is stored but not offered.
11. Salary TDS (Form 138) is in the HR product, not here.
12. TDS receivable (tax others deducted from us): a plain record matched by hand to Form 26AS / AIS; no import of 26AS.

## Accounting treatment to confirm

- TDS deducted on a bill: the vendor's balance is reduced by the tax (a journal that settles part of the bill) and credited to TDS payable (account 2120); the challan debits TDS payable and credits the bank. Interest, fee and penalty on a challan go to "Interest and late fee on tax" (5920).
- GST not claimed: debited to "GST not claimable as input credit" (5910).
- Reverse charge: debit input credit (or the not-claimed account), credit the output tax accounts; the vendor is paid without GST.
