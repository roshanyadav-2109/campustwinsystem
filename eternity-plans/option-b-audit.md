# Option B audit: CampusTwin = academic only (7 Dec 2026)

Read-only audit of branch `eternity-core`. Sources: `src/core/shared-routes.ts`, `src/components/app-shell.tsx`, `src/app/dashboard/**`, `src/lib/ops-redirect.ts`, `apps/*/src/lib/nav*.ts` and `apps/*/src/app/(app)/*`, `supabase/migrations/0053`, `0560`, `src/app/console/actions.ts`, `scripts/arch/check-boundaries.mjs`. No database was touched; no `.env*` opened. (`claims.yml` in the repo root is only a stale Playwright snapshot of Eternity HR, not a plan/claims mechanism.)

## 1. Verdict

CampusTwin has 68 dashboard route folders (about 130 page files, 33 under Settings). Counted as **features** (the unit in the tables below, a Settings section counts as one):

| Verdict | Features | Meaning |
|---|---|---|
| OK (academic) | 41 | students, parents, faculty, read-only principal/registrar views, plus academic setup |
| MOVE (office only, exists nowhere or only partly in a product) | 6 | build or finish in the product, then remove from CampusTwin |
| SPLIT (student/faculty side stays, office side leaves) | 9 | |
| DUPLICATE (office screen exists in CampusTwin AND in a product today) | 9 | CampusTwin office screen to be removed |
| Total non-conforming | 24 | |

So about 63% follow the rule; 37% do not. The important finding: the "duplicates" are mostly **soft** moves. Pages such as inventory, hostel, gate-scan, library, transport and front desk use `sendToOps()` (`src/lib/ops-redirect.ts`): a staff member who has the area in Operations (`session.opsAreas`) is redirected to ops.campustwin.org, but everyone else (and every institution without the full Ops product) still lands on the old CampusTwin office screen. Those screens must stay until Operations Basic exists (section 5), then be deleted. Finance has no such redirect at all: `/dashboard/fees` has full collection, day-end, raise-fees and fee-letter screens running in CampusTwin next to the full `apps/finance/(app)/fees/*`.

Rule applied: a role "office"/"transport"/"support"/"management"-type person doing admin work = office. "principal" reading = academic read view = OK.

## 2. Tables per area

Legend for "Exists there already?": yes / partly / no.

### 2a. Money (target: Eternity Finance, `apps/finance`)

| Feature | CampusTwin route(s) | Who uses it | Verdict | Target | Exists there? | Notes |
|---|---|---|---|---|---|---|
| Fees: collect, day end, raise fees, fee letters (higher-ed), dues/overview admin | `/dashboard/fees` (`src/app/dashboard/fees/page.tsx`, views collect/dues/receipts/dayend/overview/raise/letters, `officeOnly` flags) | office, finance_head, principal(college) | DUPLICATE | Finance | yes: `apps/finance/(app)/fees/{collect,day-close,defaulters,demands,receipts,reminders,structures,reports,payers,cheques,adjustments,concession-approvals,rules}` | Fee letters and loans: not found in finance, check before deleting. Principal/management keep a read-only view (defaulter counts). |
| Fees: parent/student side (see dues, pay online, own receipts) | `/dashboard/fees` (`ownerScreen`), `/dashboard/fees/pay`, `/dashboard/fees/payment` | guardian, student | OK | CampusTwin | n/a | Payer-facing; keep. Gateway checkout is the parent entry point. |
| Fee structure settings | `/dashboard/settings/fees` | office | DUPLICATE | Finance | yes (`fees/structures`, `fees/rules`) | |
| Payment gateway settings | `/dashboard/settings/payments` (finance_head) | finance_head | MOVE | Finance | partly (`apps/finance/(app)/settings/billing`; confirm gateway keys) | Money config belongs with Finance. |
| Scholarships admin | `/dashboard/scholarships` (admin views) | office, finance_head, principal | MOVE (in flight) | Finance | partly (`apps/finance/(app)/fees/rules` mentions scholarships; migration 0846 plan `eternity-plans/scholarships.md`) | Being moved today. |
| Scholarships apply/own status | `/dashboard/scholarships` (student, guardian) | student, guardian | OK | CampusTwin | n/a | Applicant side stays. |
| Vendor bills (store and purchase) | `/dashboard/purchase?view=bills` | office, finance_head | MOVE | Finance | yes (`apps/finance/(app)/bills`, `purchases`) | Bills and vendor payments are accounting. |
| Concession approvals, refunds | inside `/dashboard/fees` | finance_head, principal | DUPLICATE | Finance | yes (`fees/concession-approvals`, `fees/adjustments`) | |

### 2b. Library, store, inventory, hostel, mess, transport, front desk, gate, facilities (target: Eternity Operations, `apps/ops`)

| Feature | CampusTwin route(s) | Who uses it | Verdict | Target | Exists there? | Notes |
|---|---|---|---|---|---|---|
| Library: member side (search catalogue, e-library, my books, parent view of child) | `/dashboard/library`, `/library/search`, `/library/eresources`, `/library/book`, `/library/open` | student, teachers, guardian (school) | OK | CampusTwin | n/a | Read-only catalogue/OPAC for members is academic use. |
| Library: office desk (issue/return, catalogue edit, cards, holds, reports) | `/dashboard/library` (OFFICE_VIEWS), `/library/hold-actions.ts` | office, librarian | DUPLICATE | Ops | yes (`apps/ops/(app)/library/{desk,loans,catalogue,holds,cards,door,rfid,stock-check,reports}`) | `sendToOps(session,"library")` is already there for staff with Ops access. |
| Library desk (reservation queue, e-resources, usage, public switch; migration 0847) | `/dashboard/library/desk` | office, librarian, principal(college) | MOVE (in flight) | Ops | partly (`apps/ops/(app)/library/desk` exists, check it has OPAC/e-resource parts) | Today's item. |
| Store and purchase: store desk (quotations, POs, goods receipt, issue, reorder, vendors) | `/dashboard/purchase` (views orders/vendors/store/reports/rules), `/purchase/order/[id]` | office, Stores Officer, principal | MOVE | Ops | partly (`apps/ops/(app)/inventory/{items,moves,requests,count,consumption}`; no PO/quotation/vendor screens found in ops) | Needs building in Ops. |
| Purchase request (raise) and approvals | `/dashboard/purchase` (requests, approvals), `/purchase/request/[id]` | any staff, approvers | SPLIT | raise stays; approvals and slabs -> Desk or Ops | no | Faculty "raise a request" stays. Approval by amount slab is a workflow: put with Ops store, or Desk. Decide. |
| Inventory | `/dashboard/inventory` | office | DUPLICATE | Ops | yes (`apps/ops/(app)/inventory`) | already `sendToOps`. |
| Hostel: warden/office desk (rooms, roll, passes, complaints) | `/dashboard/hostel` (staff branch), `pass-actions.ts` | office, hostel warden, student_affairs, principal(college) | DUPLICATE | Ops | yes (`apps/ops/(app)/hostel/{desk,rooms,roll,passes,complaints}`) | |
| Hostel: student/parent (room, leave/outing pass request) | `/dashboard/hostel` (student/guardian branch), `family-actions.ts` | student, guardian | OK | CampusTwin | n/a | Requests; approval happens in Ops. |
| Mess | none in CampusTwin | - | OK | Ops | yes (`apps/ops/(app)/mess`) | Already the right way. |
| Transport: fleet, riders admin, conductor | `/dashboard/transport`, `/transport/riders`, `/transport/conductor` | office, transport_head, conductor | DUPLICATE | Ops | yes (`apps/ops/(app)/transport/{live,routes,buses,riders,roster,records,passes,conductor,check-pass}`) | `sendToOps` present. |
| Transport: my bus (student/parent) | `/dashboard/transport` (student/guardian branch) | student, guardian | OK | CampusTwin | n/a | |
| Transport settings | `/dashboard/settings/transport` | office | DUPLICATE | Ops | partly (`apps/ops/(app)/transport/routes`, `buses`) | |
| Front desk: visitors, gate passes | `/dashboard/front-desk` (office branch) | office | DUPLICATE | Ops | yes (`apps/ops/(app)/front-desk/{passes,log,badge}`) | Page links out to Ops. |
| Front desk: health room / medicines / pickup | `/dashboard/front-desk` (guardian branch), `/health`, `/health-room` | guardian, nurse | OK | CampusTwin | n/a | Student health is an academic-welfare record; keep (see 3). |
| Gate scan | `/dashboard/gate-scan` | office, transport | DUPLICATE | Ops | yes (`apps/ops/(app)/gate`) | `sendToOps` present. |
| Facilities booking and problem reports | `/dashboard/facilities` | staff, hostel student | SPLIT | Ops | yes (`apps/ops/(app)/facilities/{bookings,approvals}`, `maintenance`) | Staff booking and the work-order side are Ops. Student "report a problem" can stay as a request form or move; reports are already read from `ops` schema. |
| Assets, maintenance | none in CampusTwin | - | OK | Ops / Finance | yes (`apps/ops/(app)/assets`, `maintenance`; `apps/finance/(app)/assets`) | Two asset registers (ops = physical, finance = depreciation); not a CampusTwin issue. |

### 2c. People and staff (target: Eternity HR, `apps/hr`)

| Feature | CampusTwin route(s) | Who uses it | Verdict | Target | Exists there? | Notes |
|---|---|---|---|---|---|---|
| Staff leave (apply, approve, leave types) | `/dashboard/hr` (`src/app/dashboard/hr/page.tsx`, views my/requests/types) | all staff, office | DUPLICATE | HR | yes (`apps/hr/(app)/leave/{policy,team,calendar,holidays}`, `approvals`) | Page already shows "managed in Eternity HR" when linked (0572). Delete the CT version after HR Basic exists. |
| Staff attendance | `/dashboard/attendance` (staff part) | staff | SPLIT | HR | yes (`apps/hr/(app)/attendance`) | Student attendance (teacher marks, parent sees) stays. |
| Substitutions (school) | `/dashboard/substitutions` | principal, office | OK | CampusTwin | n/a | Timetable cover is academic scheduling. Leave status comes from HR. |
| Allotments (teacher to class/subject) | `/dashboard/allotments` | principal, office (erp_coordinator) | OK | CampusTwin | n/a | Academic structure. |
| Teachers list/setup | `/dashboard/settings/teachers` | office | SPLIT | HR (records) / CT (teaching roles) | partly (`apps/hr/(app)/employees`) | Employment record = HR; "who teaches what" stays. |
| Faculty workload | `/dashboard/workload` | dean, dept_head | OK | CampusTwin | n/a | Academic. |
| Positions (VC, Dean, HoD) | `/dashboard/settings/positions` | office | OK | CampusTwin | n/a | Academic roles. |

### 2d. Files, tasks, grievances, requests (target: Eternity Desk, `apps/desk`)

| Feature | CampusTwin route(s) | Who uses it | Verdict | Target | Exists there? | Notes |
|---|---|---|---|---|---|---|
| Requests inbox (Desk requests for this campus) | `/dashboard/requests`, `/requests/[id]` | office, head | OK | Desk (linked view) | yes (`apps/desk/(app)/{cases,queues,tickets}`) | This is a read-through of Desk, not a second implementation. |
| My requests (student/staff raise) | `/dashboard/my-requests` | student, guardian, staff | OK | CampusTwin | n/a | Raise side. |
| Forms | `/dashboard/forms` | all | OK (check) | CampusTwin | n/a | Admission/consent forms; if any are internal office forms they belong to Desk. |
| E-office files and tasks | none in CampusTwin | - | OK | Desk | yes (`apps/desk/(app)/{files,tasks}`) | Correct today. |
| Discipline log (school) | `/dashboard/discipline` | principal, class_teacher | OK | CampusTwin | n/a | Student-conduct is academic-welfare. |
| Feedback | `/dashboard/feedback` | class_teacher, principal, guardian | OK | CampusTwin | n/a | |

### 2e. Admissions, students, alumni, placement

| Feature | CampusTwin route(s) | Who uses it | Verdict | Target | Exists there? | Notes |
|---|---|---|---|---|---|---|
| Admissions (applications, selection, Meritto) | `/dashboard/admissions`, `/selection`, `/meritto`, `/settings/meritto` | office, principal(college) | MOVE (open question) | none yet (CRM is on the build-later list) | no | Office-only work, no product home. Either Desk (workflow) or a future CRM product. Leave until the owner decides; flag it. |
| Student records edit | `/dashboard/students/manage` | office (erp_coordinator) | OK | CampusTwin | n/a | Student master data is the academic core. |
| Students list, profile, ID card, portfolio, details | `/dashboard/students`, `/details`, `/id-card`, `/portfolio` | teachers, student, guardian | OK | CampusTwin | n/a | |
| Promotion, graduation, transcripts | `/dashboard/promotion`, `/graduation`, `/transcripts` | office, principal, student | OK | CampusTwin | n/a | Academic outcomes. Graduation "no dues" clearance reads from Finance/Ops: ok. |
| Alumni, placement | none in CampusTwin (only a "send survey to Alumni" button in accreditation) | - | OK | alumni / placement | yes | |

### 2f. Academic (all OK, listed for completeness)

Attendance (student), schedule, lessons, homework, tests, marks, reports, report cards, progress, courses, lectures, discuss, relaxations, supplementary, revaluation, exam-cell, exam-timetable, seating, scripts, question-papers, invigilation, results, returns, accreditation, outcomes (+surveys), TALK, twin, announcements, calendar, contacts, notifications, search, overview. Exam office pages (exam-cell, seating, supplementary, revaluation, transcripts, returns) are used by office-role people but are examination administration, i.e. academic, and stay.

### 2g. Settings (33 pages)

OK (academic setup): institution, programmes, positions, exam-areas, attendance-rules, evaluation, classes, teachers (see 2c), exams, report-cards, student-menu, talk, messages, files, sign-in, access, access-log, admin, support, parent-codes, developer, linked, import (academic part).
MOVE/DUPLICATE: `fees` and `payments` -> Finance; `transport` -> Ops. `import` has tabs for finance_head, librarian, transport_head: those import types go to the products.

## 3. Academic items that are in Eternity products (should maybe be in CampusTwin)

Nothing clearly academic was found in Finance, Ops, Desk or HR. Borderline:
- `apps/hr/(app)/training`, `appraisal`, `promotion` (staff): HR records, fine in HR.
- `apps/ops/(app)/hostel/roll` (hostel roll call) and `mess/sick`: welfare, but run by wardens, fine in Ops.
- `apps/ops/(app)/university`, `units` (campus hierarchy admin): organisation setup, fine in Ops but duplicates the CampusTwin campus/university settings concept; check there is one source of truth.
- Student health room (`/dashboard/health-room`, school nurse) is in CampusTwin: a clinical/welfare record, not office administration. Recommend: keep (academic-welfare), but confirm with owner.

## 4. Prioritised move list

1. **Fees office screens** (collect, day end, raise fees, letters, settings/fees, settings/payments): biggest duplicate; Finance already has the full set. Needs: a `sendToFinance` redirect like `sendToOps`, then Finance Basic, then delete CT office views (keep owner/payer screen).
2. **Scholarships admin**: move to Finance (in flight); keep applicant screen in CampusTwin.
3. **Library office desk** and `/library/desk`: Ops has them; finish desk parity (reservations, e-resources, usage, public switch from 0847), then delete CT office views (in flight for `/desk`).
4. **Store and purchase** (`/dashboard/purchase`): store/PO/quotation/vendor to Ops (no equivalent built there, only inventory), bills to Finance (`apps/finance/(app)/bills` exists), approvals decision pending (Desk vs Ops); faculty request form stays.
5. **Inventory** and **gate-scan**: pure duplicates already redirecting; delete after Ops Basic.
6. **Hostel office desk**: duplicate (Ops complete); keep student/parent pass requests.
7. **Transport office** (fleet, riders, conductor, settings/transport): duplicate; keep student/parent "my bus".
8. **Front desk office** (visitors, passes): duplicate; keep guardian pickup/medicines.
9. **Staff leave** `/dashboard/hr` and staff half of attendance: duplicate of HR; needs HR Basic (or a rule that HR is a separate paid product, in which case leave stays until HR Basic exists).
10. **Facilities staff/office side**: SPLIT to Ops (booking and work orders exist there).
11. **Admissions**: no product home; decide (Desk or future CRM).
12. Import settings by area, and teacher employment records: tidy-ups.

Order of work that avoids breaking institutions: (a) build the Basic entitlement (section 5); (b) make every CampusTwin office link a redirect to the product (extend `ops-redirect.ts` into a generic `sendTo(product, ...)` including Finance and HR); (c) only then delete the old CT office screens, which also removes their `shared-routes.ts` entries and `module` gates.

## 5. "Basic" editions: what exists and what is missing

**What exists**
- `core.product` (0053; `finance`, `hr`, `desk`, `alumni`, `learn`, `campustwin`; `ops` added in 0560, `placement` later), `core.plan` (per product, code, price_paise, period), `core.subscription` (org_id, product_code, plan_id, status trial/active/past_due/paused/...), `core.product_access` (per membership and product), `core.entitlement`-style checks in 0560-0565 (`core.sub_live`, `core.account_subscribed`, `core.account_orgs`, `core.account_subscription` view).
- `core.ensure_campustwin_subscription(p_org)` (0053 line 222): inserts a `campustwin`/`standard` subscription; called by the school and university triggers (`core.school_sync`, `core.university_sync`) when an institution is created, and run once for existing institutions at migration time. This is the only auto-granted subscription.
- **Operations is already free-ish**: 0560 treats a live `campustwin` subscription as satisfying `ops` (`p_product = 'ops' and s.product_code = 'campustwin'`) in `core.account_subscribed` and `core.account_orgs`. So "Operations Basic" is today implicit: every CampusTwin institution counts as subscribed to Ops. But there is no *basic vs full* distinction: all Ops screens are open, no plan limits or feature flags.
- Console (`src/app/console/actions.ts`): per-institution `modules` + `module_overrides` + `plan` on school/university; `core.plan` rows for `campustwin` store `features: {modules, unit}`; `public.campustwin_plan_catalog()` (0065) lists plans. The `modules` map (type `GateModule` in `src/core/routes.ts`: twin, fees, library, homework, admissions, hr, transport, hostel, student_fees, student_leave, facilities) already switches CampusTwin office areas on and off per institution.
- Per-area Ops access: `session.opsAreas` (0430 `ops_my_access`) decides who is redirected by `sendToOps`.
- `scripts/arch/check-boundaries.mjs` only keeps `src/core` and the three editions (school/college/university) apart; it knows nothing about products or Basic/full. `claims.yml` is unrelated.

**What is missing**
1. **No Finance entitlement for CampusTwin institutions.** `account_subscribed(..., 'finance')` needs a `finance` subscription; nothing grants one, and `ensure_campustwin_subscription` only creates `campustwin`. Finance Basic needs either (a) the same alias as Ops (`campustwin` counts as `finance` with plan `basic`), or (b) an auto-created `finance`/`basic` subscription from a new `core.ensure_basic_subscriptions(org)` called next to `ensure_campustwin_subscription` and backfilled for existing orgs.
2. **No `basic` plan rows** for `finance` and `ops` (only `campustwin`/`standard` and paid plans are seeded), and no way to tell "basic" from "full" in code: no `plan.features` contract (e.g. `{limits, modules}`), no helper such as `core.plan_has(org, product, feature)` and no per-product guard (`requireFeature`) in `apps/finance` / `apps/ops`.
3. **Definition of Basic is not written down**: which Finance screens (e.g. fee collection, receipts, defaulters, day close, concessions, scholarships, vendor bills) and which Ops areas (library desk, inventory, hostel, transport, front desk, gate) are in Basic, and what makes the paid version (accounting books/GST/TDS/bank, store PO and quotation, mess, maintenance, RFID, multi-unit) paid. Finance's accounting screens (journal, ledger, gst, tds, bank) look like the natural paid line; fees and receipts like the natural Basic line.
4. **Upgrade path**: console plan editor (`src/app/console/...`) edits the CampusTwin plan only; no UI/billing to upgrade a `basic` subscription to full, and `core.subscription` has no "included with campustwin" flag, so Basic must not be billed or counted as a seat.
5. **Redirects**: `src/lib/ops-redirect.ts` only does Ops, only when `opsAreas` includes the area; there is no `sendToFinance`/`sendToHr`. Same login works today (shared session cookie across `*.campustwin.org`, `apps/ops/src/lib/supabase.ts`), so no SSO work is needed.
6. **Same-login membership**: `core.profile_sync` (0053) adds `product_access` for `campustwin` only; each new Basic product needs a matching row (or the check must read the alias) for office staff to be allowed in without an invite.
7. **Data**: scholarship tables (0846), purchase tables (0850) and library OPAC tables (0847) were written for CampusTwin schemas and are not applied to the live (Hostinger) database yet, so moving them is cheaper now than after go-live.

**Suggested minimum**: add `basic` plans for `finance` and `ops`; extend the existing alias in `core.account_subscribed`/`account_orgs` to `finance` (and `ops`) via a `core.product_included(product)` table (campustwin includes ops-basic, finance-basic); read plan features from `core.plan.features`; add `sendToFinance`; write the Basic/full line into the plan rows before deleting any CampusTwin office screen.

## 6. Counts used above (for checking)

OK 41, MOVE 6 (payment gateway settings, scholarships admin, vendor bills, library desk, store desk, admissions), SPLIT 9 (purchase request vs approvals, facilities, attendance staff, teachers setup, import settings, fees settings split, hostel/transport/front-desk member sides noted in rows), DUPLICATE 9 (fees office, fee settings, concessions, library office, inventory, hostel office, transport, gate-scan, front-desk office, staff leave). Counts are by feature and approximate within +/-3 because some Settings pages and conditional menu entries are grouped; the per-row verdicts are the authority.
