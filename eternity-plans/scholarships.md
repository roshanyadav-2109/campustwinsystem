# Scholarships and sponsorships (CampusTwin) - build-later #4, built 7 Dec 2026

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

## Scope built

- Schemes: name, type (merit, need, sports, government, sponsor), sponsor, academic year, amount or % of fee, seats, fund budget, eligibility notes, documents required, application window, draft/open/closed.
- Apply: students (colleges, universities) and parents (schools) apply in the app from a scheme card; one application per student per scheme; withdraw while waiting.
- Review (office, finance head, registrar): shortlist, approve with amount awarded (checked against seats and the scheme's fund), reject with reason. Principal and Management see all, read only.
- Disbursement: award credited to a fee bill (a "Scholarship: <scheme>" concession line on the bill, same as a waiver) or recorded as paid out (bank transfer reference and date). History per student, never more than the award.
- Government tracking: per student, portal (NSP, state, other), portal application id, status (applied, verified by institute, sanctioned, credited, rejected), sanctioned amount, credited date, trail of changes. No integration.
- Sponsors: list with pledged (sum of scheme funds), awarded, disbursed.
- Reports: per scheme applicants, approved, awarded, disbursed; by class; CSV download.
- English labels only.

## Left out (owner to decide)

- Uploading proof documents (file storage is the owner's call); documents are a checklist the office ticks.
- Reversing a disbursement already credited to a bill (use a fee waiver reversal in Fees for now).
- Renewal rules (carry a scholarship to next year if marks stay above a limit), committee voting, sponsor-facing login.
- Posting scholarship income and sponsor receipts to Eternity Finance.
