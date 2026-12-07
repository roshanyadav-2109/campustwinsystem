# Build later (owner decision, 7 Dec 2026)

From the Cyborg ERP comparison (eternity-plans/cyborg-study.md). The owner said: we WILL build these, but NOT NOW.
Do not start any of them until the owner says so.

**7 Dec 2026, owner: BUILD NOW, in this order:** 4 Scholarships (CampusTwin) → 5 Library OPAC + e-library (CampusTwin) → 10 E-office file movement (Eternity Desk) → 11 Task management (Eternity Desk) → 22 Store and purchase (CampusTwin, linked to inventory). Everything else stays noted only.
**Status 7 Dec:** all five BUILT on eternity-core (migrations 0846-0850 + self-tests, not yet applied on the Hostinger database; plans: scholarships.md, library-opac.md, eoffice-tasks.md, store-purchase.md).

| # | Feature | Notes |
|---|---|---|
| 1 | On-screen marking of scanned answer books | Exam cell uploads scanned scripts (one PDF per script, linked to the existing confidential code via the QR/barcode on the book); evaluator marks per question on the page image, ticks/comments, all questions must be viewed, moderation + second evaluation, revaluation reuses scans; marks flow into results. No AI needed. Storage location: OWNER DECIDES (5-20 MB per script). |
| 2 | Webcam proctoring add-on | On top of existing lockdown proctoring (tests/proctor-actions): camera snapshots, face present / several faces, using a free in-browser model (e.g. MediaPipe); no training, no hosting cost. |
| 3 | Counselling CRM + admission funnel | Lead stages, counsellor follow-ups with reminders, conversion % by source and counsellor. |
| 4 | Scholarships / sponsorships | Apply, approve, disburse; government scholarship portal tracking; sponsors. Colleges mainly. |
| 5 | Library OPAC + e-library | Public catalogue search; e-books/journals. NAAC relevant. |
| 7 | Committee management | Committees, members, meetings, minutes (NAAC evidence). |
| 10 | E-office file movement | Files routed for approval between officers, with trail. Large universities. |
| 11 | Task management | Assign tasks to staff with deadlines and status. |
| 12 | Renewal and expiry alerts | No integration needed to start: each item (vehicle papers, insurance, fire NOC, licences, AMCs, staff documents) entered once with its expiry date (or read from an uploaded document later); reminders at 60/30/7 days to the right person. Integrations (e.g. Vahan for vehicles) are a later extra. |
| 18 | Semester registration | Full semester-wise course registration flow for colleges (basic course/exam registration exists). |
| 20 | No-dues clearance (single window) | Outside graduation too, e.g. before a TC or migration; library, fees, hostel, labs sign off. |
| 22 | Store and purchase workflow | Purchase request, approval, purchase order, goods receipt, linked to inventory. |
| 24 | LMS content | As a separate product, ETERNITY LEARN: course videos, study material, progress; for colleges teaching mostly offline that want digital learning alongside; sold separately, links into CampusTwin. |
| 25 | Email / SMS / WhatsApp integrations | Full sending through the institution's own provider keys (settings exist; sending is partial). |
| 26 | Staff appraisal + budget planning | Check what Eternity HR / Eternity Finance plans already cover, then fill the gap there. |

Not chosen (owner left out): 6 clubs and societies, 8 teacher diary / DPR, 9 student diary, 13 consultation, 14 knowledge bank, 15 virtual classroom, 16 ResumeAI, 17 on-premise, 19 mentor-mentee records, 21 event registrations, 23 hostel mess billing.
