# Store and purchase workflow (Eternity Operations + Finance; CampusTwin keeps the faculty side) - build-later #22, built 7 Dec 2026, moved to Operations the same day

## Competitor comparison (from knowledge, no live check)

- **Cyborg ERP (India):** store and purchase inside the ERP: indent, approval, vendor quotes, PO, GRN, issue to department, stock reports. Approval is one fixed route; quotes are a comparison sheet; no reorder suggestions; the PO is a plain print.
- **Camu (India):** inventory and purchase module for colleges: requisition, PO, receipt, issue; approvals by role; thin on quotations and on slab-based chains.
- **Tally Prime (India):** the purchase flow is accounting-first: purchase order, receipt note, purchase invoice, payment voucher. Excellent GST, but no indent, no approval, no departments. Eternity Finance owns that side; we keep only the bill reference and paid or unpaid.
- **Zoho Inventory / Zoho Books (global):** purchase order to receive to bill to payment; vendors with GSTIN; reorder points; partial receives; approval is one threshold. The shape we copy for PO, receive and bill; we add the department indent and amount slabs.
- **SAP Ariba / SAP MM (global):** purchase requisition, RFQ with quote comparison, award, PO, goods receipt, invoice verification, release strategies by value. We take the release strategy (slabs), the RFQ comparison (L1 or a reason) and goods receipt; we leave out catalogues, e-auctions, three-way invoice matching.
- **GeM and government-aided norms (India):** buy from GeM where listed; above a threshold take written quotations (commonly three), choose the lowest responsive (L1) or record why not, approval by the officer whose financial power covers the amount (General Financial Rules), keep the trail for audit. Built in: a quotation rule the institution sets (default above Rs 25,000, three quotes), L1 including GST or a written reason, approvers by slab, a trail on every step. GeM order numbers can be entered in the PO note; no GeM integration.

**Where we stand.** Eternity Operations already has a per-store request (store head approves, orders, receives) for hostel, mess and facility stores. It stays for those stores. What was missing against all six: an institution-wide indent that any staff member raises, approval by amount, quotations with L1, a numbered purchase order, goods receipt with rejected quantity, store issue with acknowledgement, reorder suggestions, and spend reports. Stock is the existing inventory (ops.inventory_item and ops.inventory_move), so nothing is counted twice.

## Scope built

- Vendors: name, GSTIN and PAN (format checked), contact, categories, active, inactive or blacklisted (reason). A blacklisted vendor cannot quote or be ordered from.
- Purchase request (indent): any staff member; lines from the stock list or free text, quantity, estimated rate, purpose, department, needed by. Draft, then sent.
- Approval by amount slabs (Settings of the page, set by Management, or the head/office where there is no Management): each slab is a chain of HoD, registrar or office, finance head, principal, Management. The chain is copied onto the request when it is sent. A step is skipped when nobody holds it (no HoD for the department, no Management person) or when the requester holds that level. You cannot approve your own request; a rejection needs a reason; the trail shows who and when.
- Quotations: one or more per approved request, a rate per line, GST %, terms, delivery days, validity, an external document link (https only), comparison table with L1 marked (including GST). Choosing a quotation that is not L1, or fewer quotes than the rule, needs a written reason.
- Purchase order: from the approved request and the chosen quotation, numbered PO/2026-27/0001 per institution and financial year (April to March), GST per line, delivery date and terms, ship to; draft, issued, partly received, received, cancelled (before any receipt) or closed short. A quotation more than the set percent (default 10) above the approved estimate cannot be ordered. Print page with print styles.
- Goods receipt (GRN/2026-27/0001): against an issued PO, partial allowed, accepted and rejected quantity with remarks, challan number. Accepted quantity is a "received" movement in the existing inventory (a free-text line becomes a stock item). Rejected quantity stays due from the vendor.
- Store issue (ISS/...): from the store to a department and a person; the person acknowledges in the app (the store desk records paper acknowledgement for someone with no login); returns, good (back into stock) or damaged (recorded, not stocked). Stock cannot go below zero.
- Reorder: items at or below their reorder level, less what is on order or in a request, with a suggested quantity; one tap makes a draft request.
- Vendor bills: bill number, date, amount against a PO; paid or unpaid with a payment reference and date (marked paid by the office or finance head). No ledger, no vouchers, no tax returns: that is Eternity Finance.
- Reports with CSV: spend by department, vendor and category; pending approvals; open POs; stock ledger per item; vendor bills unpaid.
- Roles: requesters = any staff; store keeper and purchase officer = the existing Stores Officer position (access type inventory_head), the office, or staff of a store unit; approvers by slab level; principal, finance head and Management read; Management also approves where a slab says so. English labels only.

## Left out (owner decides)

- Raising a new approval after a quotation exceeds the estimate: the requester raises a new request for the higher amount (no "revise" step).
- Several vendors on one request (split orders), and one PO per request only.
- Uploading the quotation or the vendor's invoice: only an external link is kept (where files go is the owner's call).
- GeM integration, e-tendering, rate contracts, vendor performance scores, three-way matching of bill to receipt.
- Consumable usage by item category budget, purchase budget per department (Eternity Finance and the budget item in build-later #26).
- Sending the PO to the vendor by email (print or save as PDF for now).
- Translations (English only until the end).
- (Done instead of left out: the per-store request is merged into this one flow, see "Where it lives".)

## Where it lives (owner rule 7 Dec, Option B)

- **Eternity Operations, Inventory area (apps/ops):** vendors, purchase requests and their approval by amount slabs (the approval steps live in Operations), quotations with L1, purchase orders with print page, goods receipt into inventory, store issue and returns, reorder, reports with CSV, slab and quotation rules. Pages: `/inventory/requests`, `/inventory/orders`, `/inventory/vendors`, `/inventory/issues`, `/inventory/reorder`, `/inventory/reports`, `/inventory/purchase-rules`. Access follows Operations: office, principal, Operations Head and the Stores Officer manage the area; staff of a store unit work with their store; management and admin scope read.
- **One request flow.** The old per-store request (one item, store head approves, mark ordered, receive) is gone as a separate system: a store request is a request with the store set, same lines, same slabs (the store head is the first step, the stores head the next). Old rows were copied once; the old table is a read-only archive.
- **Eternity Finance (apps/finance):** the vendor bill against a PO and paid or unpaid with the payment reference (Fees > Purchase bills). Books on: the bill is Finance's own purchase bill (made in Bills), linked to the PO, and its paid status follows the payment in Payments. Books off (Finance Basic): bill number, date, amount and paid with a reference, typed there. The PO's vendor links to a Finance vendor.
- **CampusTwin (academic people only):** any staff member raises a purchase request for their department, sees "My requests" with the step it waits at, and acknowledges items issued to them. Office URLs under /dashboard/purchase send office staff to Operations.

## Editions (school / college / university)

The approval chain, the default slabs, the quotation rule and the labels follow the institution. A level nobody holds is skipped when the request is sent; a level the requester holds is skipped too. The institution's own position titles are shown (Head of Department, Dean, Registrar, Vice-Chancellor ...); a plain edition name is the fallback. The institution can replace the slabs in Operations > Inventory > Purchase rules; until it does, these are used.

| | School | College | University (each campus is its own school row) |
|---|---|---|---|
| Who requests | Any teacher or staff member, for a section, subject or office ("department" is just a name here) | Faculty and staff for their department | Faculty and staff for their department or centre; store staff for their store |
| Approval chain (default slabs) | Store head (store requests), then the principal; above Rs 50,000 also Management or the trust. No HoD, registrar or dean step | Up to Rs 25,000: store head. Up to Rs 2,00,000: plus the principal or director. Above: plus the finance officer (where there is one) and Management | Up to Rs 25,000: store head, registrar. Up to Rs 10,00,000: plus the finance officer. Above: plus the Vice-Chancellor |
| Quotation rule | Above Rs 25,000, two quotations (L1 or a reason) | Above Rs 25,000, three | Above Rs 25,000, three |
| What is shown | Section or office instead of department; Principal and Management or trust labels; no dean or registrar anywhere | Department, HoD, Principal or Director, Management | Department, dean, registrar, finance officer and Vice-Chancellor under the university's own titles; campus scope comes from the campus the staff member works at |


**Owner, 7 Dec:** purchases are office work. HoDs and deans only raise requests for their department (CampusTwin); they are not in the default approval chains. An institution can still add them in its own purchase rules.

**Owner, 7 Dec (later):** approval is OFF by default: a sent request goes straight to the store. The institution switches approval on (Operations > Inventory > Approval rules) and decides how many approvers per amount; saving slabs switches it on. Institutions that already had limits in Operations keep approval on. The principal is not the store desk: a school principal only sees what is bought; a college or university principal has no purchase access (college default chains have no principal step).
