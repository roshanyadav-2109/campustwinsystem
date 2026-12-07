# Store and purchase workflow (CampusTwin) - build-later #22, built 7 Dec 2026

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
- Merging with Operations' per-store request: both exist; the Operations one stays for hostel, mess and facility stores.
