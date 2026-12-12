# Chapter 1: From first contact to enrolment

> **Update 12 Dec 2026 (owner):** the admissions office (enquiries, applications, merit and seats, offers, Meritto connection, public application form and applicant status page) was removed from CampusTwin. Admissions will be a separate Eternity admissions CRM (Version 2, after launch). All admissions tables and data are kept for the CRM to take over; students are still added directly or by import. Items below marked HAVE for admissions describe the code and database as they were; the screens are no longer in CampusTwin.

Part of the student lifecycle document. Written 10 Dec 2026 (read-only check of the code; nothing changed).

**Setting.** This chapter follows a private (unaided) autonomous college affiliated to a state university. It runs B.Tech, BBA, B.Com and MBA, has a hostel and buses, and fills seats three ways: government counselling, its own management quota, and NRI/supernumerary seats. Where a **university's own campus** or a **school** works differently, a short note says so.

**Our student.** Riya, aged 17, from a CBSE school in another district. Her parents are a shopkeeper father and a mother who makes most of the calls. Riya applies to six colleges, sits two entrance exams, and keeps one seat "parked" while she waits for a better one.

**How to read each step.** Each step has a table: **Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late**. After each stage, an **OUR PRODUCT** table marks every item with one of these:
- **HAVE**: built, with one file or migration as evidence.
- **PARTIAL**: some of it is built; the entry says what is missing.
- **MISSING**: not built.
- **WRONG PRODUCT**: built, but in the wrong product. Owner rule (7 Dec): CampusTwin is for students, parents and faculty only. Office and admin work belongs in the Eternity products. The admissions CRM has no decided home yet (Desk or a future CRM product).

> **Big finding, stated once.** Every admissions **office** screen lives in CampusTwin today: `src/app/dashboard/admissions/` (enquiries, follow-ups, offers, Admit), `.../admissions/selection/` (seats, slots, scores, documents) and `.../admissions/meritto/`. Under the owner rule all of it is **WRONG PRODUCT** until it moves to Desk or a CRM. `eternity-plans/option-b-audit.md` already lists it as "MOVE (open question)". The public, family-facing pages (`src/app/apply/`, `src/app/apply/status/[token]/`) can stay with CampusTwin's public side. The fee office has the same problem: CampusTwin's own `fees` schema is still the master, and it moves into Eternity Finance under `eternity-plans/fee-merge-plan.md`.

---

## 0. The year at a glance (college, affiliated, typical North/West India)

| Month | What is going on |
|---|---|
| Sep–Dec (year before) | Marketing plan and budget. Seat matrix approved: intake from AICTE/university, quota split from the state. Fee structure sent to the state Fee Regulatory Committee (FRC) where one exists. Brochure, website and aggregator listings refreshed. School visits and career talks begin. |
| Nov–Feb | Education fairs. Lead buying from aggregators (Shiksha, CollegeDekho, Collegedunia and similar). Digital ads. Counsellors start calling. Early-bird applications and scholarship tests. JEE Main session 1 in January. |
| Mar–Apr | Board exams. Applications peak. The college's own entrance exam or scholarship test. JEE Main session 2 in April. CUET-UG registration. |
| May–Jun | Board results (mid-May). CUET/state CET results. Merit lists. The heaviest counselling and campus-visit months. Management-quota offers. Token amounts collected. |
| Jun–Aug | JoSAA and state counselling rounds (allotments, reporting, upgrades, withdrawals). The college's seats fill, then empty, then refill. Document verification, first fee, hostel allotment. |
| Jul–Aug | Orientation and induction (AICTE asks for a 3-week induction programme; UGC's version is "Deeksharambh"). Classes start (UGC calendar: usually 1 Aug to 1 Sep). |
| Aug–Sep | Spot rounds and last-minute admissions. The government "last date of admission" falls here, and it drives the refund slabs. Lateral-entry admissions (2nd year B.Tech for diploma holders). |
| Sep–Nov | University enrolment / registration forms and fees sent. Eligibility certificates for other-board students. Pending documents chased. Provisional admissions confirmed or cancelled. Scholarship portals (NSP and state portals) open. |

**University's own campus:** the same months, but there is no affiliation step. The university itself issues the enrolment number at admission and often admits through its own portal or CUET.
**School:** the cycle is Oct–Mar for nursery to class 1 and Mar–Apr for class 11. There is no university enrolment; APAAR and PEN (UDISE+) come instead. (The owner dropped the RTE 25% quota.)

---

## 1. Before the student knows the college: making her aware

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Marketing / admissions head | Plans campaigns: Google/Meta ads, Instagram reels, YouTube, newspaper and hoardings. Lists the college on aggregators. Buys lead packs. | Sep–Mar | Budget, campaign name, landing pages, tracking links (UTM). Each lead carries its source. | Which sources pay off. Aggregators sell the same lead to five colleges. Leads cost Rs 50–500 each. | No pipeline in May. Money spent with no idea what worked. |
| Admission counsellors / outreach team | Visit schools (career talks, sponsoring the farewell, a "scholarship test" held in the school). Collect name and phone lists. | Oct–Feb | School-wise lists, often paper sheets or Excel. Consent is rarely taken properly (a DPDP risk). | Which schools to visit. School principals may want a favour in return. | Rivals get the school first. |
| Outreach team | Runs a stall at education fairs (Times, HT, local fairs). Scans QR codes and collects forms. | Nov–Mar | Fair name and date; a burst of 200–2,000 raw leads, many junk. | Leads are duplicated across fairs and aggregators. | Leads go cold within 48 hours if nobody calls. |
| Current students, alumni, staff | Refer cousins and friends. Some colleges pay a referral bonus or fee waiver. | All year | Referrer's ID, referred person's details. | Bonus paid only when the referred student actually joins and pays. Disputes over "who referred first". | Referrers get no bonus and stop referring. |
| Agents / consultants | Bring students, mostly for management or NRI seats and from other states. Paid commission per confirmed admission. | Apr–Sep | Agent agreement, student list, commission rate. | A sensitive area: commission is paid only after the refund window closes. Agents may "sell" one student to two colleges. | Commission disputes; the agent sends students to rivals. |
| Prospective student / parent | Sees an ad or reel, hears from a senior, reads aggregator reviews and NIRF rank, watches YouTube campus tours. | Any time | Nothing yet. | Compares 5–10 colleges at once. | — |

**OUR PRODUCT — awareness**

| Item | Mark | Evidence / what is missing |
|---|---|---|
| Lead source on each enquiry | PARTIAL | `admission_enquiry.source` allows only walk_in, phone, online, referral, other, meritto (`supabase/migrations/0042_admissions.sql`, `0345_meritto_connect.sql`). There is no campaign, fair, school-visit, aggregator, agent, UTM or ad-click field. |
| Campaigns, fairs and school visits as records (cost, leads, conversions) | MISSING | No campaign or event table. Placement has its own company CRM (`0404_plc_company_crm.sql`); admissions has nothing like it. |
| Aggregator lead intake | PARTIAL | Only Meritto (NoPaperForms) by webhook, and it keeps confirmed students only (`0345_meritto_connect.sql`, `src/app/dashboard/admissions/meritto/`). Nothing for Shiksha, CollegeDekho or Collegedunia, and no generic lead webhook or CSV import. |
| Referral tracking and bonus | MISSING | `source = 'referral'` exists, but there is no "referred by" person and no bonus. |
| Agents / consultants and commission | MISSING | — |
| Consent at lead capture (DPDP) | PARTIAL | Consent is captured on the public form (`consent_at`, `consent_by`, `0621_admission_conditions.sql`). Leads typed in by the office or imported have no consent proof. |

---

## 2. Enquiry: the first contact

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Student / parent | Fills the website "enquire now" form, calls the admission helpline, sends a WhatsApp message to the number on the ad, or walks in with a parent. | Jan–Aug, peaking May–Jul | Name, mobile, email, city, course of interest, class 12 stream, expected or actual marks, entrance exam taken. | Gives a fake or old number, or the parent's number. Sends the same enquiry 3 times through 3 channels. | — |
| Front office / receptionist | Takes walk-ins and calls, notes them in a register or the CRM, and passes them to a counsellor. | Same day | Walk-in slip. | Walk-ins at peak (June Saturdays) mean queues and slips that never get typed in. | A lost walk-in is the most expensive loss: the family was ready to join. |
| Admission office (CRM owner) | Removes duplicates and assigns each lead to a counsellor (round robin, by region, or by course). | Within hours | Lead owner, first-response time. | **Duplicate rule:** the same phone from an aggregator and a walk-in. Who owns it, the first counsellor or the one who converted? Fights between counsellors over credit. | The lead sits unassigned and a rival calls first. |
| System / office | Sends an automatic acknowledgement (SMS/WhatsApp/email) with a brochure and fee PDF. | Instantly | Message templates. | DLT-registered SMS templates are needed in India. WhatsApp Business templates need approval. | The family thinks nobody saw it. |

**OUR PRODUCT — enquiry**

| Item | Mark | Evidence / what is missing |
|---|---|---|
| Public enquiry/application form | PARTIAL | `src/app/apply/page.tsx`, `src/app/apply/actions.ts` (with DPDP consent). The form uses **school words** ("child", "parent", "previous school", "class"). It has no college fields: course/programme preference (1st, 2nd), stream, class 12 marks, entrance exam and score, category, city or state. |
| Office-typed enquiry (call, walk-in) | HAVE, WRONG PRODUCT | `createEnquiry` in `src/app/dashboard/admissions/actions.ts`; the office screen is in CampusTwin. |
| WhatsApp / phone-call capture (IVR, missed call, click-to-WhatsApp) | MISSING | No inbound WhatsApp or telephony connector. |
| Duplicate check | PARTIAL | The public form refuses the same phone and name in the same admission year (`src/app/apply/actions.ts` line ~77). `admission_duplicates()` finds possible duplicates, including across campuses (`0621`). There is no **merge** of two enquiries and no lead-ownership rule. |
| Assignment to a counsellor | HAVE, WRONG PRODUCT | `admission_enquiry.assigned_to` (`0042`). Manual only: no round robin, territory or course routing. |
| Automatic acknowledgement with brochure | PARTIAL | `notify_applicant()` sends SMS/WhatsApp/email through `admission_update` (`0177_admissions_offers.sql`). It covers status changes, not "thank you, here is our brochure and fee sheet". |

---

## 3. The counsellor's follow-ups (the longest stage: weeks to months)

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Admission counsellor | Calls the lead, answers questions on course, placements, hostel and fees, and records the outcome (interested, call later, not reachable, wrong number, joined elsewhere). Sets the next call date. | From day 1, every 2–7 days, more often near results | Call log: time, duration, outcome, note, next date. Lead stage (hot, warm, cold). | **Procrastination:** "call after results", "call after JEE round 2", "father will decide". Phone switched off. A student who is keen while the parent is not. | A cold lead. Colleges say most leads that are not called within a day are lost. |
| Counsellor | Invites the family for a campus visit (lab tour, hostel tour, meeting a faculty member) and books a slot. | May–Jul weekends | Visit date, who came, which counsellor met them. | No-shows (about half). The family turns up without notice. | Families who never see the campus join less often. |
| Counsellor (sometimes the HoD) | Holds a counselling session: course fit, career path, and how this college compares with rivals the family names. | At visit or on a video call | Notes on objections (fees, distance, placements). | Comparison sheets against rival colleges. Inflated placement claims are a known abuse. | — |
| Counsellor + admission head | **Fee discussion:** gives a fee quote, instalment options and a loan tie-up. Discusses a **scholarship** (merit slab on class 12 %, entrance score, sports, sibling, girl child, defence ward) and concessions. Bargaining is common. | Before applying, and again before paying | Written fee quote; scholarship slab; any special concession needs the director's approval. | Counsellors promise concessions they cannot give. A written approval trail is needed. | Disputes at payment time ("you promised 20% off"). |
| Parent | Calls repeatedly: father one day, mother the next, uncle the third, each to a different counsellor. Asks the same questions. Asks "is the seat still there?" | Daily in June–July | — | Every counsellor needs the whole history on one screen. | Contradictory answers; loss of trust. |
| Admission head / director | Sets **counsellor targets** (applications, admissions, revenue per counsellor). Reviews the funnel daily in peak season. Incentives are paid on conversions. | Weekly; daily in June–July | Funnel by source, counsellor, course and city; conversion %; the gap to target. | Counsellors chasing targets may grab others' leads or misreport stages. | Targets missed with nobody seeing it until August. |

**OUR PRODUCT — follow-ups**

| Item | Mark | Evidence / what is missing |
|---|---|---|
| Follow-up notes with next date | HAVE, WRONG PRODUCT | `admission_followup` and `admission_enquiry.next_follow_up` (`0042`); due list via `followUpsDue` (`src/lib/data/admissions.ts`). |
| Reminders to the counsellor (push, email, "my calls today") | PARTIAL | The due list shows only on screen; no notification to the counsellor was found. |
| Structured call outcomes, lead temperature, call log with time | MISSING | Notes are free text; statuses are only new, contacted, visit_scheduled, applied, ... (`0177`). |
| Click-to-call / call recording / IVR | MISSING | — |
| Campus visit booking (slots, no-show) | PARTIAL | Only the status `visit_scheduled`. No visit slots; test and interview slots exist (`0112`) but not visits. |
| Written fee quote to an applicant | MISSING | No fee estimate before the student exists. Fee structures are in CampusTwin fees and Finance (`apps/finance/src/app/(app)/fees/structures`). |
| Scholarship promise at enquiry/offer | PARTIAL | Scholarships are run in Finance (`0846_scholarships.sql`), but only for enrolled students or payers. Nothing is attached to an applicant or offer (`eternity-plans/digii-study.md` row "Scholarship mapping"). |
| Concession promise with approval trail | PARTIAL | Concession approval (maker-checker) exists for students (`0641_fee_bill_guards_waivers.sql`, `apps/finance/src/app/(app)/fees/concession-approvals`). It cannot be given at offer stage. |
| One timeline per family (all calls, all relatives) | PARTIAL | Follow-ups per enquiry; no link between sibling or duplicate enquiries. |
| Counsellor targets, incentives, funnel by counsellor | MISSING | Only a report by source exists (`sourceReport`, `src/lib/data/admissions.ts`). "Counselling CRM + admission funnel" is item 3 on `eternity-plans/build-later.md`. |

---

## 4. Application form and application fee

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Student (often with a cyber-café or the counsellor filling it) | Fills the online form (or a paper form bought at the office). Personal, parent, address, academic and entrance details; category; programme preferences; hostel/transport interest. | Jan–Jul | Photo and signature scan; 10th and 12th marksheets (12th "awaited" before May); entrance scorecard; category, EWS, domicile and income certificates; Aadhaar; APAAR ID; for NRI: passport, visa and sponsor's proof. | Results not out yet, so the form is accepted with "result awaited". Wrong spellings: the name must match the 10th marksheet. Many students leave the form half-done ("incomplete applications"). | An incomplete form is not considered for merit. |
| Student / parent | Pays the application fee (Rs 500–2,000) online or at the counter. | With the form | Payment reference and receipt. | The payment succeeds at the bank but the gateway returns "failed", so the family pays twice and wants a refund. Fee waived for some categories or for scholarship-test toppers. | The form is not "submitted". |
| Admission office | Checks completeness, follows up on missing fields, gives an **application number**. | Rolling | Application number. | — | — |
| Counsellor | Chases incomplete applications ("you were 80% done"). | Daily | — | Procrastination: the student waits for one more result. | — |

**OUR PRODUCT — application**

| Item | Mark | Evidence / what is missing |
|---|---|---|
| Online application (same form as enquiry) | PARTIAL | `src/app/apply/` creates an enquiry with status "applied". No application number (offer numbers exist: `offer_no`, `0177`). No save-and-continue, no draft, no applicant login. |
| Academic details, marks, entrance score, "result awaited" | MISSING | Only `score` and `score_note`, which the office types for merit (`0112_admissions_pipeline.sql`). |
| Category / EWS / PwD / domicile on the application | MISSING | Category exists only after admission, in `student_identity.category` (general/sc/st/obc/ews, `0075_student_profile.sql`). Domicile is not stored anywhere. |
| Applicant uploads documents | MISSING | Only the office uploads documents (`signAdmissionDoc` / `recordAdmissionDoc`, `src/app/dashboard/admissions/selection/actions.ts`; table `admission_document`, `0112`). The family's status page has no upload. |
| Document checklist per programme/category | MISSING | `admission_document.kind` is free text. |
| Application fee online | HAVE | `payApplicationFee` in `src/app/apply/status/[token]/actions.ts`, `fees.payment_order.enquiry_id` (`0177`), posted to Finance as "Application fees" (`0670_link_fees_handoff.sql`). |
| Application fee at counter | HAVE, WRONG PRODUCT | `app_fee_amount/paid_on/ref` (`0112`), typed on the CampusTwin selection screen. |
| Application fee waiver by category | MISSING | One fee per institution (`school.application_fee`, `0177`). |
| Applicant bulk import (paper forms, fair lists) | MISSING | Noted in `eternity-plans/digii-study.md`. |

---

## 5. Eligibility, entrance / merit / interview, quotas

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Admission office / eligibility clerk | Checks eligibility against university and AICTE rules (for example B.Tech: PCM with 45% overall, 40% for reserved categories; subject combinations; age). | After results (May–Jun) | Marksheets, subject list. | Other-board students need a university **eligibility certificate** (fee plus documents). Foreign boards need **AIU equivalence**. A gap year needs a gap affidavit. | An ineligible student admitted means the university will not enrol them; the seat is wasted and refunds follow. |
| Admission office / exam cell | Holds the college's own entrance test or scholarship test, and/or a personal interview (MBA: GD-PI). | Mar–Jun | Hall ticket, slot, score, interviewer remarks. | Absent at the test, so rescheduled. Online test proctoring. | — |
| Admission committee (principal/director chairs) | Builds the **merit list** per programme **and per quota/category**. Applies tie-breaks (higher PCM, then older candidate, or similar). Publishes it on the website/notice board. | Jun–Jul, then each round | Merit formula (e.g. 50% entrance + 50% class 12), seat matrix by quota. | **Quotas:** government (state CAP rounds; the college only receives allotments), management (often 15–30%, as the state allows), NRI/OCI/foreign (often up to 15% supernumerary), **lateral entry** (diploma holders into 2nd year, about 10% supernumerary under AICTE), PwD (5% horizontal), and girls in some states. Vertical (SC/ST/OBC/EWS) and horizontal (PwD, women) reservations. | Wrong quota counting leads to AICTE/state penalties and court cases. |
| State counselling authority (outside the college) | Allots government-quota students to the college. The student "reports" to the college within the window. | Jul–Aug, several rounds | Allotment letter, roll number of the counselling. | The student "freezes" or "floats" the seat (waits for an upgrade). Seats vacated in round 2 go to round 3 or to management. | — |

**OUR PRODUCT — selection**

| Item | Mark | Evidence / what is missing |
|---|---|---|
| Eligibility rules per programme | MISSING | No minimum marks, subject or age rules. |
| Test / interview slots with capacity, attendance | HAVE, WRONG PRODUCT | `admission_slot`, `admission_booking` (`0112`, `0116`). |
| Scores and merit list with tie-breaks | PARTIAL | `admission_merit()` ranks by score, then sibling, then earlier enquiry (`0112`, `0116`). No weighted formula, no college-style tie-breaks (PCM, age), no published list. |
| Seat matrix by quota and category, supernumerary seats | MISSING | Seats are per class only (`admission_seat`, `0112`; also noted in `eternity-plans/digii-study.md`). |
| Category-wise merit, vertical/horizontal reservation | MISSING | — |
| Government-counselling allotment import / reporting | MISSING | — |
| Lateral entry (admit into 2nd year / 3rd semester) | PARTIAL | Admit can place a student in any class or section (`admit_enquiry`, `0621`). There is no lateral-entry flag, no credit transfer and no diploma eligibility check. |
| University eligibility certificate / AIU equivalence tracking | MISSING | — |
| Online entrance test | PARTIAL | Online tests exist for enrolled students (`0501_online_exam_patch.sql` and tests modules). They are not wired to applicants. |

---

## 6. Offer letter and seat acceptance (token amount)

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Admission office, approved by principal/director | Issues an **offer / provisional admission letter**: programme, quota, fee, last date to accept, documents to bring. | Jun–Aug, each round | Offer number, expiry date, fee schedule, scholarship in the offer. | Management-quota offers above the published fee are illegal in many states (capitation ban); approvals must be recorded. | — |
| Student / parent | Accepts by paying a **seat-acceptance (token) amount** (Rs 10,000–50,000, often adjusted later in the fee) by the deadline. | Within 3–7 days | Token receipt. | **Procrastination and seat blocking:** pays tokens in two colleges while waiting for JoSAA/state rounds, then withdraws one. Asks for the deadline to be extended "just till Friday". Pays part of the token. | The seat goes to the waiting list; the offer lapses. |
| Admission office | Moves the **waiting list** when an offer lapses or is declined; issues new offers. | Daily in peak | Waiting-list rank. | The waiting list must follow merit and quota. | Seats stay empty at the start of the session (lost revenue, and lower NIRF/AICTE intake ratios). |

**OUR PRODUCT — offer and acceptance**

| Item | Mark | Evidence / what is missing |
|---|---|---|
| Offer with number, letter and expiry | HAVE, WRONG PRODUCT | `makeOffer`, `offerLetterData` (`src/app/dashboard/admissions/actions.ts`); `offer_no`, `offer_expires_on` (`0177`). The 0177 header says "(schools)"; the letter has no fee, quota or scholarship block for colleges. |
| Family accepts or declines online | HAVE | `respond_offer` via `src/app/apply/status/[token]/actions.ts`. |
| Accept at the office | HAVE, WRONG PRODUCT | `acceptAtOffice` (`src/app/dashboard/admissions/actions.ts`). |
| Token / seat-acceptance fee tied to acceptance | MISSING | Accepting needs no payment. Meritto's token fee is only a note (`0345` header: "No Finance link: the token/admission fee is a note"). `eternity-plans/digii-study.md` lists "Fee from offer stage" as PARTIAL. |
| Deadline extension with reason | PARTIAL | The office can make a new offer with a new date; no recorded "extension" step. |
| Automatic waiting list | HAVE | `waitlisted_at`, `auto_waitlist` (`0177`); seat freed on cancellation moves the list (`0621`). |
| Messages at each step (SMS/WhatsApp/email) | HAVE | `notify_applicant()`, event `admission_update` (`0177`). |
| Approval of offers (director) and capitation-safe audit | MISSING | Any office user can offer; no approval step. |

---

## 7. Document verification

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Document verification staff (admission office, sometimes faculty on duty) | Checks **originals** against uploaded copies: 10th (date of birth), 12th marksheet and passing certificate, TC / school leaving certificate, **migration certificate** (when the board differs from the university), character certificate, caste certificate, **OBC non-creamy-layer** (current financial year), **EWS** income and asset certificate (current financial year), domicile, income certificate (for fee reimbursement or scholarship), Aadhaar, APAAR ID, entrance scorecard, allotment letter, gap affidavit, medical fitness, photos. Keeps attested photocopies. | At reporting (Jun–Aug) | A checklist per student with "seen original / copy kept / pending". | **UGC rule: the college must not keep original certificates** (verify and return). Some colleges still keep them to stop students leaving, and this produces complaints. | Fake marksheets slip through. Later the university refuses enrolment. |
| Verification staff | Records **pending documents** (12th marksheet not yet issued, migration certificate takes 4–8 weeks, caste certificate "applied for"). Takes an **undertaking** to submit by a date, and admits **provisionally**. | Same visit | Undertaking with due date, signed by student and parent. | Procrastination: the deadline passes and the student keeps attending. | Provisional admission is cancelled, or the university enrolment is blocked. |
| Principal / director | Approves exceptions (provisional admission, a category change when the certificate is missing, so the student is moved to general). | As needed | Approval note. | Category without a certificate means the student pays the general fee or the quota seat is lost. | — |
| Data entry operator | Types data from the documents into the system. | Same day | — | **Wrong data entry:** name spelt differently from the 10th marksheet, swapped date of birth, father's name. Errors that reach the university are expensive to fix later (affidavit, gazette notification). | The wrong name is printed on the degree. |

**OUR PRODUCT — verification**

| Item | Mark | Evidence / what is missing |
|---|---|---|
| Store applicant documents privately | HAVE, WRONG PRODUCT | `admission_document` with private keys in the institution's admissions folder (`0112`, `0116`). |
| Mark a document verified | PARTIAL | One `verified` boolean. No "original seen / returned", no verifier name or time, no checklist, no expiry (for example the EWS/NCL financial year). |
| Provisional admission with pending-papers date, overdue list, confirm | HAVE | `set_provisional`, `confirm_admission`, `provisional_students()` (`0624_provisional_admission.sql`). |
| Signed undertakings (pending documents, conduct) | MISSING | — |
| Originals-held register (if the college keeps any) | MISSING | — |
| Identity and category record after admission | HAVE | `student_identity`: APAAR, PEN, Aadhaar last 4 only, category, religion, BPL (`0075`); more fields in `0176_udise_fields.sql`. |
| Correction of wrong data with history | PARTIAL | Every change to the profile and identity rows is logged (`trg_log_change`, `0075`). There is no "name correction" request with proof (affidavit) and no lock once the university has the record. |

---

## 8. First fee payment and receipts

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Accounts / cashier | Collects the first fee: tuition (year or semester), development fee, university fees (enrolment, exam), caution deposit (refundable), hostel and mess, transport, uniform/kit, insurance. Issues a receipt. | At admission; for government-quota students within the reporting window | Fee demand, receipt number (per financial year), mode (cash, UPI, card, cheque, DD, NEFT, gateway). | **Full / instalment** (two semesters, or 3–4 parts with the director's approval). **Part payment** with a promise date. **Education loan:** the bank needs an admission letter and a fee letter, and disburses to the college weeks later, so the student joins with only the token paid. **Scholarship / fee reimbursement** (state schemes for SC/ST/OBC/EWS): the student pays nothing or a part, and the college carries a receivable until the state pays (sometimes a year later). **Concession** (sibling, staff ward, merit). Cash limit: Rs 2 lakh (Income Tax s.269ST). | No roll number or ID card until paid; class access may be blocked. |
| Cashier / accounts | Handles **cheque bounce**: reverses the receipt, levies a bounce charge, informs the student, and asks for a DD or online payment. Repeat bouncers must pay by DD only. | 3–10 days after deposit | Bank return memo. | The admission may be cancelled if payment is not made good by the date. | A student attends with no fee paid. |
| Accounts | Issues **fee letters** (for loans, visas, employer reimbursement) and the yearly **tuition fee certificate** (s.80C). | On request | Letter number. | — | The loan is not disbursed. |
| Gateway / bank | Online payment fails or is pending; the money is deducted but no receipt is issued. | Any time | Gateway order reference. | Reconciliation the next day. | Duplicate payments that need refunds. |

**OUR PRODUCT — fees** (under the fee merge, all of this ends up in Eternity Finance; today CampusTwin's `fees` schema is the master)

| Item | Mark | Evidence / what is missing |
|---|---|---|
| Fee heads, instalments, one-time admission fee | HAVE, WRONG PRODUCT (until merge) | `0066_fees_instalments_concessions.sql` (CampusTwin). Finance also has `apps/finance/src/app/(app)/fees/structures`. |
| First bill created automatically on Admit | PARTIAL | `admit_enquiry` (`0621`) makes the student but no bill. `fee_bill_joiner` (`0646_fee_joiner_hostel_rent.sql`) bills a late joiner, but it is a separate manual step. |
| Bill before the student exists (offer-stage fee) | MISSING | Only the application fee can attach to an enquiry (`payment_order.enquiry_id`, `0177`). |
| Part payments, receipts per financial year, separate refund series | HAVE | `0640_fee_receipts_approvals.sql`, `0067_receipt_numbers_per_school.sql`. |
| Online gateways (7 providers) | HAVE | `src/core/payments/*` (per `eternity-plans/fee-merge-plan.md`). |
| Cheque bounce as its own reversal step, cheques-in-hand | HAVE | `0640`, `0670_link_fees_handoff.sql`; Finance `apps/finance/src/app/(app)/fees/cheques`, `.../pdc`. A bounce charge and a "DD only" flag for repeat bouncers were not found. |
| Loan as a payment mode, fee letter requests | HAVE | `0071_fee_letters_and_loans.sql`; Finance `.../fees/letters`. No "loan pending, allow joining" flag that holds the dues without late fees. |
| Concessions with approval | HAVE | `0641_fee_bill_guards_waivers.sql`; Finance `.../fees/concession-approvals`. |
| Government fee reimbursement / scholarship receivable | PARTIAL | NSP/state application status in `fin.scholarship_govt` (`0846`). No "fee due from government" split on the bill. |
| Refundable caution deposit | HAVE | Deposit heads go to "Refundable deposits" (`0670`). |
| Cash limit (s.269ST) check | Not verified | Not looked at in this pass. |

---

## 9. Seat withdrawal and refund

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Student / parent | Applies to withdraw: got a better college in a counselling upgrade, changed course, family reasons. | Mostly Jul–Sep | Withdrawal form, cancelled cheque or bank details, original fee receipts, and the "no dues" signatures (library, hostel). | Ghosting: simply stops coming and never applies. The college must still decide (cancel after N days of absence). | — |
| Admission office + accounts | Calculates the refund by the **UGC refund policy**: withdrawal 15 or more days before the notified last date of admission gives 100% less a processing fee (at most 5%, capped at Rs 5,000); within 15 days before, 90%; up to 15 days after, 80%; up to 30 days after, 50%; later, nothing. Refundable deposits are returned in full. Original documents are returned at once. | Within the UGC time limit | Refund note, approvals, bank transfer reference. | AICTE has its own (similar) rule. The state counselling body may have its own rule for government seats. Colleges that refuse refunds face UGC/AICTE complaints and consumer court cases. Agent commission must be clawed back. | Complaints on the UGC/AICTE grievance portals; penalties. |
| Principal / finance head | Approves the refund (maker-checker). | Same week | Approval. | — | — |
| Admission office | Frees the seat and offers it to the next on the waiting list. | Same day | — | After the last date, a vacated seat may stay empty for the whole programme. | — |

**OUR PRODUCT — withdrawal and refund**

| Item | Mark | Evidence / what is missing |
|---|---|---|
| UGC refund slabs, quote from the last date of admission | HAVE | `0649_fee_refund_policy.sql`; Finance `apps/finance/src/app/(app)/fees/refund-policy`. |
| Refund needs approval | HAVE | `0640` (maker-checker). |
| Admission cancelled frees the seat and moves the waiting list | HAVE | `student_leave` reason `cancelled` (`0620_student_status_foundation.sql`, `0621`). |
| Withdrawal request raised by the student/parent online | MISSING | The office records it. |
| No-dues clearance before refund | PARTIAL | Clearance exists for graduation (`0481`, per `fee-merge-plan.md`); not wired to an admission cancellation. |
| Return of original documents logged | MISSING | — |
| "Never joined / stopped coming" auto-flag | MISSING | — |

---

## 10. Enrolment: admission number, roll number, university registration, APAAR / ABC

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Admission office / registrar office | Gives the **admission number** (the college's permanent number) and puts the student in a programme, semester and section. | At confirmation | Admission number series (e.g. 2026/BT/0123). | Numbers must never repeat, even after a cancellation. | — |
| Academic office / HoD | Gives a **class roll number** (often after the late admissions settle, sorted by name). | 1–2 weeks into term | Roll list. | Roll numbers are re-done after spot admissions, which confuses attendance. | — |
| Registrar office → **university** | Sends the **enrolment / registration** forms and fees for all admitted students (often through the university's portal), with eligibility documents and migration certificates. The university issues an **enrolment / registration number**. | Sep–Nov, with a late fine after the deadline | Student list in the university's format, category, photos, signatures, enrolment fee. | Wrong data at this step is printed on marksheets and degrees. Students with pending documents cannot be enrolled. The university may reject an ineligible admission. | No enrolment means no exam form, no hall ticket and no result. |
| Student + registrar office | Creates or links the **APAAR ID** (which is also the **ABC ID**, the Academic Bank of Credits, through DigiLocker). Parent consent is needed for minors. The college uploads credits to ABC later. | At admission or in the first semester | APAAR ID, Aadhaar-based eKYC. | Name mismatch between Aadhaar and the marksheet blocks APAAR creation. | Credits cannot be stored; NEP exit options are blocked. |
| Exam cell (later) | Gives the exam roll / seat number for each exam. | Before exams | — | Different from the class roll number. | — |

**OUR PRODUCT — enrolment numbers**

| Item | Mark | Evidence / what is missing |
|---|---|---|
| Admit in one step: student, class place, parent, profile, duplicate check across campuses | HAVE, WRONG PRODUCT | `admit_enquiry` (`0621_admission_conditions.sql`) via `admitEnquiry` (`src/app/dashboard/admissions/actions.ts`). |
| Admission number unique, suggested pattern | HAVE | Unique ignoring case (`0621`); next number suggested (`docs/campustwin/roadmap.md`, 0061 note). |
| Roll number at admit | HAVE | `p_roll` in `admit_enquiry` (`0621`). No bulk "renumber by name" after late admissions found in this pass. |
| University registration number field, unique across campuses | HAVE | `student.university_reg_no` (`0174_batch_e_review.sql`), unique across a university's campuses (`0624`). |
| University enrolment submission (list export, enrolment fee, deadline, accepted/rejected) | MISSING | The number is typed in by hand; no tracking of the enrolment batch. |
| APAAR ID stored, unique per institution | HAVE | `student_identity.apaar_id` (`0075`, `0076_apaar_unique_per_institution.sql`). |
| ABC credit upload file | HAVE | `abc_credit_export()` (`0470_cbcs_registration.sql`). |
| APAAR creation, consent and DigiLocker verification | MISSING | — |
| Programme / branch / quota / category of admission on the student record | PARTIAL | `student_profile.admitted_class` (`0075`) only. The admission quota (management, government, NRI, lateral) is not kept, but NIRF, AICTE and fee rules need it. |

---

## 11. Getting ready to join: ID card, logins, hostel, transport, mess, welcome kit, anti-ragging

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Admission office / IT | Prints the **ID card** (photo, programme, blood group, emergency number, QR or barcode for gate, library and mess). | Before or at orientation | Photo, signature. | Missing photos; a lost card means a reissue and a fee. | Gate and library problems in week 1. |
| IT department | Creates the **student login** (institution email on Google Workspace/Microsoft 365, ERP/LMS, Wi-Fi) and the **parent login** for the app. Sends credentials by SMS/email. | The week before classes | Username, temporary password, or a "sign in with Google" link. | Parent number wrong or shared by siblings; the student uses a personal Gmail instead; forgotten passwords on day 1. | The student misses timetables, LMS and notices. |
| Hostel office / warden | Takes the hostel **choice made at admission** (AC/non-AC, sharing), allots a room, collects hostel fee, mess advance and caution deposit. Takes the hostel undertaking, local-guardian details and a medical form. | Jun–Aug, before arrival | Hostel application, local-guardian details, medical certificate, photos. | More demand than beds, so a waiting list (first-years often get priority). Late joiners get leftover rooms. Room-change requests in week 1. | Student turns up with luggage and no room. |
| Transport office | Takes the route and stop choice, issues a bus pass, bills the transport fee. | Before classes | Address, stop. | No seat on a route; a stop is added mid-year. | Student cannot reach college. |
| Mess / caterer | Records veg/non-veg/Jain preference and allergies; issues a mess card. | At hostel check-in | Diet preference. | — | — |
| Admission office / store | Issues the **welcome kit** (handbook, calendar, uniform or lab coat, ID lanyard, sometimes a laptop/tablet). | Orientation day | Issue register. | Size mismatches, kits short. | — |
| Student **and** parent | Submit the **anti-ragging undertaking** online on the national anti-ragging portal (UGC Regulations 2009, as amended) and give the college the registration number or emailed copy. | Before or at admission | Undertaking reference number. | Many forget. The college must collect 100% and report compliance. | UGC/AICTE non-compliance; the student is not formally admitted in strict colleges. |
| Dean of students / principal | Runs **orientation / induction** (AICTE 3-week student induction; UGC "Deeksharambh"): welcome address, rules, anti-ragging talk, mentor allotment, campus tour, library and lab introductions, club fair, bridge courses. | 1–3 weeks at term start | Schedule, attendance, mentor-mentee list. | Late admissions miss orientation and get a short catch-up. | The student starts with no mentor and does not know the rules. |
| Mentor / class advisor | Meets the mentees; collects background, interests and any special needs. | Week 1–2 | Mentor record. | — | Early drop-outs are not caught. |

**OUR PRODUCT — joining**

| Item | Mark | Evidence / what is missing |
|---|---|---|
| ID card with QR, reprint, lost card revoked, public check | HAVE (office screen in CampusTwin is arguably WRONG PRODUCT) | `0089_id_cards.sql`, `src/app/dashboard/id-card/page.tsx`. Used by gate and mess scans in Ops. |
| Parent login | HAVE | Admit creates the guardian with an email for Google/Microsoft sign-in (`0621`). One-time parent codes/QR (`0511_ct_parent_codes.sql`, `src/app/parent-join/actions.ts`). |
| Student login | PARTIAL | Sign-in matches records by email (`src/lib/auth/resolve-login.ts`). There is no creation of an institution email account (Google Workspace/M365) and no credential slip sent at admission. |
| Welcome message on admit | HAVE | "Admission complete. Welcome to {school}..." (`0177`, line ~328). |
| Hostel allocation, rent billing, deposit | HAVE | Ops hostel (`0315_ops_hostel.sql`, `apps/ops/src/app/(app)/hostel`); rent billing (`0646`). |
| Hostel / transport / mess **choice captured at admission** | MISSING | The application and offer collect no preference. Hostel, transport (`src/app/dashboard/transport/riders`, `0317_ops_transport.sql`) and mess diet (`0315`) are set by staff after the student exists. No hostel waiting list for applicants. |
| Welcome kit issue | MISSING | Ops inventory exists (`apps/ops/src/app/(app)/inventory`), but nothing issues items to a student. |
| Anti-ragging undertaking collection and compliance count | MISSING | Desk has the anti-ragging **committee and complaint** workflow (`0353_desk_statutory_workflows.sql`), not the undertaking collection. |
| Orientation / induction programme (schedule, attendance, catch-up for late joiners) | MISSING | Only the general calendar. |
| Mentor allotment at joining | Not verified | Mentors appear in higher-ed roles (`docs/campustwin/higher-ed-plan.md`); allotment at admission not checked in this pass. |

---

## 12. Late admissions after classes start

| Who | What they do | When | Documents / data | Decisions and exceptions | If skipped or late |
|---|---|---|---|---|---|
| Admission office | Admits spot-round and last-round students (and lateral entry) weeks after classes started, up to the notified last date. | Aug–Sep (sometimes Oct with university permission) | Same documents; often more pending. | Permission from the university after its cut-off. Pro-rata fees or the full fee (college policy). | — |
| HoD / class teacher | Counts attendance from the joining date (not from day 1). Arranges catch-up classes and notes. Adds the student to the timetable, LMS and electives. | First week after joining | Joining date. | Electives may already be full. | Attendance shortage wrongly blocks the student's exam. |
| Accounts | Bills the joiner (full or pro-rata). | At joining | — | — | — |

**OUR PRODUCT — late joiners**

| Item | Mark | Evidence / what is missing |
|---|---|---|
| Joiner billing (full or pro-rata, one-time heads once) | HAVE | `fee_bill_joiner` (`0646`). |
| Attendance counted from joining date | Not verified | Not checked in this pass; worth a test. |
| Admission year separate from the running year | HAVE | `school.admission_year_id` (`0621`). |
| Last date of admission per year | HAVE | Kept for refund slabs (`0649`). It does not block admits after that date or ask for university permission. |

---

## 13. Real-life messiness: checklist

| Situation | What really happens | Our product |
|---|---|---|
| Student applies to 6 colleges and ghosts | Stops picking up after paying a token elsewhere. Counsellor marks "not reachable" for weeks. | `not_interested` / `declined` statuses (`0177`). No "lost to which college" reason or lost-reason report. **PARTIAL** |
| Seat blocking with tokens in two colleges | Withdraws after the counselling upgrade; asks for the token back. | Refund slabs **HAVE** (`0649`); tokens themselves **MISSING**. |
| Late documents | Migration certificate arrives in November. | Provisional with due date **HAVE** (`0624`). Reminder messages to the student before the due date: **not found**. |
| Cheque bounce | Reverse, charge, demand a DD, maybe cancel. | Reversal **HAVE** (`0640`); bounce charge and auto-message **not found**. |
| Part payment / loan pending | Joins with the token; the loan comes in September. | Part payments and loan mode **HAVE**; a "loan awaited" hold that stops late fees and blocks **MISSING**. |
| Wrong data entry | Name or date of birth typed wrongly; discovered at university enrolment. | Change log **HAVE** (`0075`); correction request with proof and a lock after university submission **MISSING**. |
| Duplicate enquiries | Same family via an aggregator, a fair and a walk-in; two counsellors claim it. | Duplicate finder **HAVE** (`0621`); merge and ownership rule **MISSING**. |
| Parents calling repeatedly | Each call goes to a different person. | One follow-up timeline per enquiry **HAVE**; caller history across relatives' numbers **MISSING**. |
| Counsellor targets | Daily funnel review in June. | **MISSING** (build-later #3). |
| Same student re-applies next year (dropper) | New year, old record. | Duplicate finder looks at on-roll students and enquiries (`0621`); a cross-year enquiry history view was not checked. |
| Student already on rolls at another campus of the same university | Should be a transfer, not a new admission. | Duplicate check across campuses **HAVE** (`0621`); campus transfer exists (`0185_university_workflow.sql`). |

---

## Notes for a university's own campus and a school

- **University campus:** the university issues the enrolment number at admission, so there is no affiliation batch (step 10 becomes one step). It often runs CUET-based or its own entrance merit, with several schools and departments and campus-wise seat matrices. Our campus hierarchy and the cross-campus duplicate and unique-registration checks (`0049_university_campus.sql`, `0621`, `0624`) fit this case.
- **School:** parents enquire for a "child". Selection is by interaction or test for nursery and by marks for class 11 stream. Documents are the birth certificate, TC and previous report card. There are no quotas apart from the dropped RTE quota, no university enrolment, and APAAR/PEN go to UDISE+ (`0109_udise_export.sql`, `0176`). Our current admissions screens were **built for schools first** (wording, offer letter, 0177 header), which is why the college fields are the gap.

---

## Gaps in our product, ranked

1. **Admissions office has no right home.** Enquiries, follow-ups, selection, offers, Admit and Meritto all sit in CampusTwin (`src/app/dashboard/admissions/`). Decide Desk or a CRM product and move them. Admit itself (creating the student) stays a CampusTwin database step, called from the new home.
2. **No counsellor CRM.** Missing: structured call outcomes and lead stages, reminders to counsellors, click-to-call or call logs, round-robin assignment, lead ownership and merge, visit booking, counsellor targets and a funnel by source, counsellor, course and city. This is the main revenue tool for private colleges (build-later #3; Cyborg and Digii both have it).
3. **The application is school-shaped.** Missing college fields: programme preferences, stream, class 12 marks and "result awaited", entrance exam and score, category, EWS, PwD, domicile, hostel and transport interest. There is no application number, no save-and-continue, and the applicant cannot upload documents.
4. **No quota/category seat matrix or reservation-aware merit.** Seats are per class only. Missing: government, management, NRI, supernumerary and lateral-entry seats, vertical and horizontal reservation, weighted merit formula, government-counselling allotment import, and recording the admission quota on the student.
5. **No token / seat-acceptance fee and no fee before the student exists.** Acceptance is free, so seat blocking cannot be controlled. Also missing: a written fee quote for applicants, and scholarships or concessions attached to an offer.
6. **University enrolment is a typed field only.** Missing: an enrolment batch in the university's format, enrolment fee, deadline and late fine, accepted/rejected tracking, eligibility certificate and AIU equivalence, and a lock on name and date of birth after submission with a correction request.
7. **Document verification is one tick box.** Missing: a checklist per programme and category, "original seen / returned", verifier and time, certificate validity (EWS/NCL financial year), signed undertakings, and reminders before the provisional due date.
8. **Joining tasks are missing.** No anti-ragging undertaking collection and compliance count, no orientation/induction schedule with attendance, no welcome-kit issue, no hostel/transport/mess preference at admission (and no hostel waiting list for applicants), and no institution email or credential slip for students.
9. **Money edges.** Admit does not raise the first bill automatically. Missing: a "loan awaited" hold, bounce charge with "DD only" flag, a government fee-reimbursement receivable split on the bill, and a student-raised withdrawal request with no-dues and return of documents. Fees themselves still sit in CampusTwin until the fee merge into Finance.
10. **Lead sources and channels.** Missing: campaigns, fairs and school visits as records with cost; aggregator and generic lead webhooks beyond Meritto; WhatsApp and IVR inbound; referral and agent tracking with bonus or commission; consent proof for office-typed and imported leads.
11. **Smaller items.** Missing: approval of offers by the director, lost-reason report ("joined which college"), blocking admits after the last date unless the university permits it, and bulk applicant import. Not verified in this pass: attendance counted from the joining date, roll renumbering after late admissions, and mentor allotment at joining.
