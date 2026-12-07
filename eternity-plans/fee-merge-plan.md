# Fee merge plan: CampusTwin fees move into Eternity Finance (Option B)

Drafted 7 Dec 2026 (read-only planning; nothing changed). Migration numbers refer to supabase/migrations. "(P0)" = check on the live data first.

## 0. Findings that shape the plan
1. **Three fee paths run today:** (A) CampusTwin `fees` schema is the master; (B) nightly `public.post_fees_to_finance` (cron `fees-finance-nightly`, 02:15 IST; 0069, 0339b, 0587, 0642) posts cash-basis day journals, marks `fees.fee_payment.fin_voucher_id`; (C) the money link `campustwin_finance_fees` (0581, 0612, 0670) posts each bill as a sales invoice/credit note and each payment as a receipt (`core.link_fin_voucher`, `core.link_fin_fee_line`). B already skips campuses/payments that C handles. Target (D): Finance's own fee functions, posting to the ledger only when books are on.
2. **Finance fees need books today:** `fin.fee_head.account_id` NOT NULL, `fin.fee_receipt.voucher_id` NOT NULL (receipt no. = voucher no., `fin.collect_fee`), `fin.fee_setup` refuses without books, fee menus need `ctx.setUp`. So Finance Basic = a real refactor of the 0329/0340/0341d fee functions (pattern: `fin.scholarship_books_on`, 0846).
3. **Fee bills are a spine for academic modules:** ≥9 FKs to `fees.fee_invoice` (exam supp/reval/transcript/exam registration, course_registration, semester_registration fine, transfer_request, ops.mess_bill, fees.invoice_sponsor) and gates read bill status (hall tickets 0698 `overdue_fees`/`fee_relaxed`, attendance holds 0131, graduation clearance 0481, CBCS `trg_cbcs_invoice_paid`, transport fee flags 0257/0317). **Keep bill ids stable.**
4. **Identity:** Finance payers have no campus-student id; reuse the link's `fin.party` (`core.link_fin_party` 'student:<id>'), as scholarships do with campus_school_id/campus_student_id.
5. **Online payments:** CampusTwin has 7 providers (`src/core/payments/*`: razorpay, cashfree, ccavenue, easebuzz, hdfc, payu, hosted), multi-bill orders (0801), admission application fees (`fees.payment_order.enquiry_id`). Finance has only Razorpay payment links that make a voucher, not a fee receipt.

## 1. Gaps Finance must close before any cut-over
| Id | Gap | Size |
|---|---|---|
| G1 | Books-off fee engine: nullable account_id/voucher_id, own receipt series continuing CampusTwin numbers, every fee function branches on `fin.books_on(org)` | L |
| G2 | Campus payers (campus_school_id, campus_student_id, reuse link party) + sync from CampusTwin (admit, class change, promotion, exit, guardian contact) | M |
| G3 | Academic-year structures per campus/year/class, one instalment plan per year, copy last year, mid-year joiner pro-rata | M |
| G4 | Concession parity: amount per year, several heads per rule, auto rules (sibling, staff ward) | S-M |
| G5 | Ops fee hooks: transport/hostel annual amounts (`fin.payer_extra`), mess bills via `fin.add_charge`, hostel rent | M |
| G6 | Fee letter requests (loan/visa/employer; higher-ed) in Finance | S-M |
| G7 | Payment mode `loan` | XS |
| G8 | `is_tuition` head + tuition (80C) certificate | S |
| G9 | Multi-provider gateways per org + fee pay orders/events completing into `fin.fee_receipt` (adapters and routes stay in CampusTwin; only RPCs change) | L |
| G10 | Import opening dues per payer | S |
| G11 | Refund policy slabs + quote (higher-ed) | S |
| G12 | Sponsor share on a bill (or fold into scholarships, D7) | S |
| G13 | Reports by campus class/section and academic year; principal read-only counts | S |
| G14 | Nightly fine run cron per org | S |
| G15 | Finance Basic menus and guards | M |

CampusTwin office features that leave (collect, dues, receipts/cheques, day end/cashiers, raise fees/instalments/joiner, heads, structures, instalments, concessions, late fees, waive/cancel/refund, maker-checker, credits, sponsor shares, hostel rent, transport fee, mess posting, fee letters, loan payments, tuition certificate, overview, gateway settings, opening balances, console fee zone, to-do counts) all map to Finance screens or the gaps above. Family features (fees page, multi-child, home cards, pay online, admission fee, course/exam fees, scholarships) stay in CampusTwin reading Finance.

## 2. Data mapping (summary)
- school -> Finance org via `core.link_fin_org`; student -> `fin.payer` (one per org+campus student, party reused); guardians keep CampusTwin logins (`app.owns_student`); staff -> Finance roles (finance_head -> finance_head, office -> accountant/cashier (D4), cashier -> cashier, principal/management -> approver).
- `fees.fee_head/_structure/_instalment/_concession_type/student_concession/fee_late_rule` -> `fin.fee_head/fee_structure(+_line)/fee_instalment/concession_rule/payer_concession/fine_rule`.
- `fee_invoice(+_line)` -> `fin.fee_demand(+_line)` with **`ct_bill_id` = CampusTwin invoice id**; concession lines spread over charge lines; "Scholarship: X" lines become waivers.
- `fee_payment` -> `fin.fee_receipt(+_alloc)` (same receipt numbers), refunds/cancels/bounces -> `fin.fee_adjustment`/status, cheques -> `fin.fee_cheque`, cash_day -> `fin.fee_day_close`, letters, gateway orders/events (same public_id), profiles.
- Import is **state-based** (D5): per bill paid, per receipt amount, per day totals and per student credit match exactly; per-receipt allocation may differ from history.
- History: all non-test rows for all years imported; pending approvals/concessions/letters drained before freeze; `fees` schema kept read-only as archive (D9).
- New `fin.fee_ct_map` makes import idempotent and enables recon and rollback.
- **Bill-id continuity:** new campus demands draw ids from the CampusTwin invoice sequence; FKs re-pointed to `fin.fee_demand(ct_bill_id)`; `fees.fee_invoice` becomes a compatibility read view (union during waves, by `fees.school_source`); all writers rewritten to `public.ct_raise_bill(...)`; paid-status hook `public.ct_on_bill_paid`.
- **Books state per campus:** L (link on) -> drain link, import with existing vouchers, nothing re-posted; N (nightly) -> run nightly up to freeze, import without vouchers, one opening receivable journal (D3, CA); B (no books) -> Basic, nothing posts. Trial balance and voucher count must be identical before/after import, else roll back. After last wave: unschedule `fees-finance-nightly` and `fees-late-nightly`, retire the link, rewire `notifications-fee-due`.
- Scholarships (0846): backfill payer_id, map campus_invoice_id -> demand_id, relax num_nonnulls checks, rewrite campus branch of `fin.scholarship_disburse` and `public.scholarship_my`.

## 3. Finance Basic provisioning (prerequisite)
1. `core.plan` row finance/fin_basic (price 0, books false, fees/scholarships/gateway true); paid plans books true; `core.subscription.included_with='campustwin'`.
2. `core.plan_has(org, product, feature)`; `fin.books_on(org)`.
3. `core.ensure_basic_subscriptions(org)` beside `core.ensure_campustwin_subscription` in school/university sync + one backfill. **If the account already has a Finance org, do not create Basic; route to it** (avoid two Finance orgs breaking `core.link_fin_org`).
4. Basic org set-up: fin.settings, fee settings (branding), receipt series continuing CampusTwin numbers, memberships/product_access/role grants, `core.profile_sync` gives new office staff Finance access.
5. App: `my_context` returns books/fees_ready; books groups hidden when books off; `requireFeature('books')` upgrade page; `fin.post_voucher` refuses without books.
6. Upgrade Basic -> full: chart of accounts + `fin.fee_books_start(org, from_date)` opening journal; no data move.
7. Same login; `src/lib/product-redirect.ts` generalising `ops-redirect.ts` (`sendTo(product, area, path)`).

## 4. Migration, rehearsal, reconciliation, cut-over, rollback (all via migrate.sh; reserve 0860-0879)
- 0860 basic plans · 0861 books-off fee engine · 0862 campus payers/structures/concessions/loan/tuition/reports + map + ct_bill_id · 0863 ops hooks, letters, opening dues, refund policy, sponsor, fines cron · 0864 gateways/orders · 0865 CampusTwin read API + school_source + ct_raise_bill + compat view · 0866 writers rewritten · 0867 import/recon/rollback functions · 0868 freeze (auto-unfreeze) · 0869 cut-over per wave · 0870-0872 clean-up · 0879 archive drop (after D9).
- **Rehearsal:** at least three full runs on the sandbox (fresh R2 backup) for ALL schools; drive the apps (guardian with two children, cashier, finance head, Basic and books orgs; collect, cancel, bounce, refund, instalment, mess, supplementary fee, test gateway, scholarship credit, pending order after switch); rollback two schools and recon; exit = two clean runs in a row. Set-based, watch size and timeouts.
- **Reconciliation (all zero):** per school, per student (incl. credit), per head x year, per day x mode, per receipt number, cheques, day closes, gateway orders, letters/concessions/structures, every FK bill id + status, academic gates (`overdue_fees`, `guardian_home`) for every student, books unchanged.
- **Cut-over per wave:** W0 demo/sample, W1 one real school, W2 the rest (P0). T-7 staff logins + sandbox practice, drain pendings; T-1 freeze set for 05:00 (auto-unfreeze 09:00, outside 15:30-23:00 IST); 05:00 fee writes frozen, family page shows a short notice, new orders stop 15 min before, callbacks queued; 05:10 cut-over in one transaction (recon or snapshot failure = no change); on success reads and writes switch, link/nightly skip the school; 07:00-08:00 smoke checks.
- **Rollback:** failed run auto-unfreezes; within 14 days (D10) `fin.fee_ct_rollback(school)` copies post-switch rows back (same ids and receipt numbers), switches the school back, recon; real postings stay; R2 restore only for database-wide corruption.

## 5. CampusTwin screens
- New read/pay functions (same names/signatures for payments so routes and adapters don't change): `my_fee_ledger`, `my_fee_summary`, `my_fee_receipt`, `my_tuition_certificate`, `my_fee_letters`/`request_fee_letter`, payment order functions on `fin.fee_pay_order`, principal counts, gates via `ct_bill_state`, open API/webhook and notifications moved to Finance tables.
- `src/lib/data/fees.ts` split: family part kept (fees-family.ts), office part deleted in P7. `src/app/dashboard/fees/page.tsx`: family view kept; office views redirect to Finance; principal/management read-only overview (D6). Settings fees/payments, office components, office-home fee card, gateway settings, opening-balance import redirect then delete; shared-routes office entries removed in P7; console fee zone reads Finance; Ops mess bills read via ct_bill_id.

## 6. Risks (mitigated)
Books-off refactor breaking Finance-only customers (every test runs books on and off; 0861 live a week first) · a second Finance org per institution (provisioning rule) · admission no./head/receipt clashes across campuses (per-campus uniqueness, D2) · negative receivable for nightly schools (opening journal) · gateway callbacks during freeze (same public_id, replay) · academic gates misreading (bill-id continuity + recon) · timeouts/bloat (set-based, per school, measured) · allocation differences (D5) · office staff on day one (logins T-7, same login, deep links) · demo rebuild wiping imports (W0) · scholarship checks · migrate.sh timing (early-morning window) · receipt numbers (kept) · vault secrets (rewritten in migration, tested).

## 7. Owner decisions
D1 Basic = true no books (recommended) or hidden books · D2 multi-campus: one Finance org per campus or per university; prefixes · D3 opening receivable account for nightly schools (CA) · D4 office staff default accountant or cashier; who approves · D5 accept state-based history allocation · D6 principal/management keep read-only fee card in CampusTwin · D7 sponsor shares: Finance share or scholarships · D8 hostel/transport amounts set in Ops or Finance · D9 how long the `fees` archive is kept · D10 rollback window (14 days) · D11 gateway keys owned by the Finance org · D12 admission application fees in Finance (applicant payer or plain receipt) · D13 Basic includes payment links and cheque register?

## 8. Phases
| Phase | Content | Size |
|---|---|---|
| P0 | Live-data checks (books state per school, counts, multi-org accounts, collisions, pendings, NIRF fee reads) + decisions | 2-3 days |
| P1 | Finance Basic foundation (0860, 0861, nav/guards, product-redirect); ship to Finance customers first | 2-3 weeks |
| P2 | Finance gaps (0862-0864 + screens) | 4-5 weeks |
| P3 | CampusTwin read API + family pages behind school_source | 1.5 weeks |
| P4 | Cross-module retarget (writers, gates, API, notifications, Ops mess, console) | 2 weeks |
| P5 | Import/recon/rollback functions, office redirects, three rehearsals | 1.5 weeks |
| P6 | Cut-over waves (a morning each + 14-day watch) | S per wave |
| P7 | Clean-up; archive drop after D9 | 1 week |

About 12-14 weeks before the first real cut-over. Key files: 0329_fin_fees.sql, 0581_link_fin_fees.sql (+0670, 0339b), 0846_scholarships.sql, src/lib/data/fees.ts + src/app/dashboard/fees/page.tsx, 0535_schema_fees.sql.

## 9. Owner decisions (7 Dec 2026)
- D1: Finance Basic = true no books (as recommended).
- D2: BOTH models, with a switch per university: one Finance org for the whole university OR one per campus (setting chosen by the institution; campus-wise heads and receipt prefixes either way).
- Logins (owner on "3"): Finance and the other office products are used through the institution's POSITION accounts (position-wise institutional email, e.g. accounts@, cashier@, registrar@), not personal accounts. Roles attach to the position account; when the person changes, the account stays.
- D3: opening receivable account per recommendation (Fees receivable brought forward; CA confirms).
- D4: yes (fee office = accountant, counter-only = cashier, principal/management = approver), applied to the position accounts.
- D5: as recommended (state-based history: totals exact per bill/day/student/receipt).
- D6-D13: recommended defaults (principal read-only card; sponsor shares as scholarships; hostel/transport amounts in Operations; archive until FY 2026-27 audit closed; 14-day rollback; gateway keys with the Finance org; admission fees in Finance; Basic includes payment links and cheque register).
