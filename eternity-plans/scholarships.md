# Scholarships and sponsorships (Eternity Finance, student side in CampusTwin) - build-later #4, built 7 Dec 2026

## Competitor comparison (from knowledge, no live check)

| Product | What it does for scholarships | Gap we fill |
|---|---|---|
| Cyborg ERP (India) | Fee concession heads per student, category-wise (SC/ST/OBC, staff ward); no application flow | Concession only: no scheme, no apply, no sponsor ledger |
| Camu (India) | Scholarship as a fee waiver/discount rule on the fee plan; some NSP status fields in admissions | No student-side application, no approval trail |
| Fedena / Entab (India, schools) | Fee discounts by category or amount, applied by the office | Discounts, not scholarships: no scheme, seats, sponsor, or disbursement history |
| Ellucian Banner / Colleague (global) | Financial Aid module: funds, award packages, disbursement, satisfactory-progress checks; heavy, US federal-aid shaped | Powerful but far too complex for Indian colleges; no NSP/state portal tracking |
| PowerSchool / Blackbaud (global) | Awards and discounts per student; Blackbaud has a full scholarship application portal with committees | Committee workflow is overkill; no India government-scheme tracking |
| Common ground for all | Money lands as a discount on the bill | We do the same (credit on the bill) and add the application, shortlist, sponsor totals and portal tracking |

What we take: the fee-credit mechanism of the Indian ERPs (a concession line on the student's bill, so receipts and dues stay right), the scheme + application + award flow of Blackbaud/Ellucian, kept small. What we add that nobody in India shows: government portal tracking (NSP / state: portal application id and status entered by staff), and a sponsor ledger (pledged against awarded against disbursed).

## Where it lives, and why (owner rule, 7 Dec)

CampusTwin is only for academic people (students, parents, faculty); office and administration staff work in the Eternity products. A first version was built in CampusTwin the same day with staff tabs; it was moved, before anything was applied to a database. Administration is now in **Eternity Finance** (Fees area, "Scholarships"), because awards end up as fee concessions and payments, which Finance already owns. CampusTwin keeps only the student and parent page.

- Finance: `apps/finance`, routes `/scholarships` (Schemes), `/scholarships/applications`, `/payouts`, `/government`, `/sponsors`, `/reports` (+ CSV). Tables `fin.scholarship_sponsor / _scheme / _application / _disbursement / _govt` (migration 0846), keyed by org_id, Finance's row rules and audit trail, writes only through `fin.scholarship_*` functions.
- CampusTwin: `/dashboard/scholarships` for students and parents (apply, my applications, awards, payments, government status), through `public.scholarship_open / _apply / _withdraw / _my`. Staff menu entries and the office, principal and Management views are gone.

## Roles in Finance

Read: accountant, approver, auditor, viewer, finance head (a cashier sees none). Schemes and opening or closing them: finance head (it sets money policy, like concession rules). Sponsors, entering an application, government records, paying out: accountant or head. Deciding an application: approver or head. A bank payout follows Finance's payment approval rule (default over Rs 50,000 a second person approves).

## How CampusTwin and Finance meet

A student or parent applies in CampusTwin. The database finds the Finance books of the student's campus the same way the money links do (the institution account, and the books chosen for the campus when there are several); the application is stored in those books with the student's name and admission number copied, tied to the campus student id. No Finance books for that campus: the page says scholarships are not offered. Finance-only customers use fee payers (`fin.payer`) instead and enter applications for them in Finance (or the school can be linked later). Staff in Finance can also enter an application for a CampusTwin student of a linked campus.

## Works with or without accounting (Finance Basic)

Owner decision: every CampusTwin institution gets a free Finance Basic (fees, receipts, concessions, scholarships, no books); full Finance is the paid upgrade. Nothing here needs the books: `fin.scholarship_books_on(org)` (settings and the fee concession account exist) decides only whether a ledger entry is made.
- A fee credit for a payer is a waiver on the fee demand (as `fin.fee_waive`). Books on: Dr Fee concessions / Cr receivable (payer ledger). Off: the demand changes only.
- A fee credit for a CampusTwin student adds a "Scholarship: <scheme>" concession line to the student's CampusTwin bill; the Fees link posts it to Finance as a credit note when the books and the link exist. Finance posts nothing itself for this.
- A bank payout needs a reference and date. Books on: Dr Fee concessions / Cr the chosen bank or cash account. Off: recorded only.
- No Basic provisioning or licensing is built here; the check is simply whether accounting is set up.

## Scope built

- Schemes: name, type (merit, need, sports, government, sponsor), sponsor, fee year, amount or % of fee, seats, fund budget, eligibility, documents checklist, application window, draft / open / closed.
- Applications: shortlist, approve with the amount awarded (checked against seats and the fund), reject with a reason, withdraw while waiting; staff can enter one for a student.
- Payouts: credit on a fee bill or bank payout, never more than the award, history per application.
- Government tracking: portal (NSP, state, other), application id (unique per portal), status trail, sanctioned amount, credited date. Seen by the student. No integration.
- Sponsors: list with pledged (sum of scheme funds), awarded, paid; can link to a customer or vendor in the books.
- Reports: totals, by scheme, by sponsor, CSV of schemes, applications, payouts, government records, sponsors.
- English labels only. Self-test: scripts/test-0846.sql (two organisations plus a Basic one, linked campus, refusals, isolation).

## Left out (owner to decide)

- Uploading proof documents (file storage is the owner's call); documents are a checklist staff tick.
- Reversing a payout already credited to a bill.
- Renewal rules, committee voting, sponsor-facing login.
- Sponsor money received (a sponsor's cheque as a receipt against the fund), and a separate ledger per fund.
- A Finance-only school applying itself (students are payers with no login; staff enter for them).
