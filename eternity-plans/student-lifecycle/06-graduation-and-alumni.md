# Chapter 6: Final semester to graduation, and becoming an alumnus

Written 10 Dec 2026 (read-only check of the code; nothing changed).

**Reference student:** Riya, B.Tech (Computer Science), private autonomous college affiliated to a state university, CBCS under NEP 2020, final (8th) semester. Hosteller, on a state post-matric scholarship plus an education loan, placed in campus recruitment in semester 7. Where a **university campus** (it awards its own degree) or a **school** (Class 12 leaving) differs, it is noted in a "Differs" line.

**Our product legend:** HAVE (one path as evidence) / PARTIAL / MISSING / WRONG PRODUCT (owner rule 7 Dec: CampusTwin is for students, parents and faculty; office work goes in Eternity Finance / Operations / Desk / HR; the placement cell is Eternity Placement; alumni work is Eternity Alumni). "CT" = CampusTwin; migrations are under `supabase/migrations/`. Several office screens in this chapter (clearance board, convocation, certificate register, transcripts desk) were built in CT before the 7 Dec rule; they are marked "office side in CT (pre-7 Dec)": the owner decides whether they move.

**Roles:** student/graduate, parent, exam cell / Controller of Examinations (CoE), registrar / academic office, accounts, librarian, hostel warden and mess, HoDs and lab in-charges, sports officer, transport office, placement officer (TPO), project guide and external examiner, affiliating university, DigiLocker / NAD / ABC (government), alumni office and alumni association, IQAC.

**Autonomous college vs affiliated university, who does what at the end:**

| Item | Autonomous college (our reference) | Affiliated non-autonomous college | University campus / department | School (Class 12) |
|---|---|---|---|---|
| Final exams and grade sheets | College (CoE) | University | University | Board (CBSE/state) |
| Consolidated marksheet / transcript | College | University (college forwards) | University | Board marksheet |
| Provisional certificate | College (some states: university) | University | University | Not applicable |
| Degree certificate | **University** (college name printed "of the affiliated college") | University | University | Not applicable |
| Convocation | University-wide; some autonomous colleges hold a "graduation day" too | University | University | Farewell only |
| Migration certificate | University | University | University | Board (on request) / school TC |
| TC, character, conduct, MOI | College | College | Department / registrar | School |
| NAD / DigiLocker upload | University (college supplies data) | University | University | Board |

---

## 0. The shape of the final stretch (typical calendar)

| # | Phase | Typical timing | Main roles |
|---|---|---|---|
| 1 | Final-semester registration (and any backlog courses) | Dec-Jan | Student, advisor, office |
| 2 | Major project / internship semester, reviews, report, plagiarism check | Jan-Apr | Student, guide, HoD |
| 3 | Project viva with external examiner | Apr-May | HoD, external, CoE |
| 4 | Final end-semester exams | Apr-May | CoE |
| 5 | No-dues drive (library, hostel, accounts, labs, sports, placement, transport) | May-Jun, straight after exams | Every department, registrar |
| 6 | Final results, credit completion check (degree audit) | Jun-Jul | CoE, registrar |
| 7 | Provisional certificate, consolidated marksheet, TC, character certificate, refunds | Jul-Aug | CoE, registrar, accounts |
| 8 | Supplementary exam for those with backlogs | Jul-Aug | CoE |
| 9 | Convocation (degree) | 6-18 months after results | University, college |
| 10 | NAD / DigiLocker / ABC upload | Within weeks of results / after convocation | University, CoE |
| 11 | Placement closure (joining), NIRF/NAAC data | Jul-Dec, then every year for 3 years | TPO, IQAC |
| 12 | Alumni registration, surveys, events, giving | From graduation, for life | Alumni office, association |
| Years later | Transcripts, verification (WES, employers), duplicate certificates, name corrections | Any time, often 2-15 years later | Graduate, CoE, registrar |

---

## 1. Final semester registration, project and viva

| Step | Who | What | When | Data / documents | Decisions & exceptions (incl. procrastination) | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 1.1 Final-semester registration | Student; advisor/HoD approves | Register for semester 8: project, electives, any backlog courses, MOOC credits still needed | Dec-Jan | Registration slip, credits so far | Fee overdue or library book overdue blocks it; student forgets to add a backlog course and finds out only at degree audit | Cannot sit exams; a semester lost | HAVE: `0213_semester_registration.sql` (blocks on fees/library/hold, approvals), min credits `0216_min_credits.sql`, backlog classes `0220_backlog_classes.sql` |
| 1.2 Credit gap check before the last semester | Advisor, HoD, registrar | "You still need 6 open-elective credits and an NSS audit course" warning | Start of final semester | Credit summary by category | Mostly not done in reality: students learn of gaps after results. A good system warns now | Graduation delayed by a semester or a year | PARTIAL: degree audit can be run on the batch any time (`0480_degree_audit.sql`, `public.degree_audit`) and the student sees their own audit (`src/components/graduation/student-graduation.tsx`); no automatic "you are short" warning at registration |
| 1.3 Project group, title and guide | Student, HoD (allotment), guide | Form team, propose title, guide allotted; some do the project at a company (internship semester) | Sem 7 end / sem 8 start | Title, abstract, guide, company NOC | Students change titles late; industry project with a company mentor needs an NOC and the company's confidentiality | Review marks lost | MISSING: no project/guide allocation; only assessment kind 'project' in `0490_obe_depth.sql` |
| 1.4 Project reviews (zeroth, mid, final) | Guide, review panel | Two or three reviews with marks | Every 4-6 weeks | Review rubric, attendance at review | Students skip review 1, "catch up" in review 2; guide on leave | Lower internal marks | PARTIAL: marks can be entered as assessment components (`0490_obe_depth.sql`, kinds project/presentation/seminar); no review schedule or panel |
| 1.5 Report submission and plagiarism check | Student, guide, library (plagiarism software, e.g. Drillbit / Turnitin as per UGC 2018 rules) | Report PDF, similarity report, guide's certificate | 2-3 weeks before viva | Report, similarity %, declaration | Real: report finished the night before; similarity over the limit, resubmitted; binding shop queue | Viva postponed | MISSING (no project report upload, no similarity record) |
| 1.6 Viva voce with external examiner | HoD fixes; CoE appoints external; external examines | Viva, marks sheet signed by internal + external | After final exams or before | Examiner appointment, TA/DA bill, marks sheet | External cancels; viva rescheduled; absentees get a second date | Result withheld for the project course | PARTIAL: marks entry as an assessment; external examiner appointment and remuneration MISSING (remuneration is office work: Eternity Finance/HR) |
| 1.7 Internship credits (NEP mandatory internship) | Student, TPO / internship cell, HoD | Internship certificate and report counted as credits | Summer before final year / internship semester | Company certificate, report, evaluation | Certificate never submitted; fake certificates checked against company | Credit missing at degree audit | PARTIAL: Eternity Placement tracks internships with completion letter (`0408_plc_offers_ppo_internships.sql`); credits counted in CT only as a "condition ticked per student" (`graduation_rule_extra`, `0480_degree_audit.sql`); no automatic link |

Differs: **School** has no project/viva in this sense (practical exams by the board). **University department** same as here.

---

## 2. Final exams and final results

| Step | Who | What | When | Data / documents | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 2.1 Exam registration and hall ticket for the last time | CoE, student | Register for final exams and any backlog papers | 2-4 weeks before | Hall ticket | Blocked for fees, attendance shortage, debar | Cannot appear | HAVE: hall tickets `0129_hall_tickets.sql`, debar block `0632_acad_debar_and_result_holds.sql` |
| 2.2 Final exams, valuation | CoE | Exams, valuation, moderation | Apr-May | Answer scripts, award lists | Same as every semester (chapter 4) | — | HAVE (chapter 4) |
| 2.3 Final results published | CoE (autonomous) / university | Semester grade sheet, SGPA, CGPA, class/division | 30-45 days after last exam (NAAC 2.5.1 measures this) | Result, grade sheet | Results **withheld** for malpractice, unpaid fees, missing internal marks, project marks not received | Job offers need the final marksheet by joining date; higher-study admissions abroad need it by Aug/Sep | HAVE: `0126_higher_ed_results.sql`, `0128_publish_results_setbased.sql`, withheld results logged and told `0632_...`, NAAC 2.5.1 `0637_acad_naac_mooc_convocation_holds.sql` |
| 2.4 Revaluation / photocopy of final papers | Student, CoE | Request within 7-15 days, fee | After results | Request, fee | Students in a hurry for joining ask for "fast-track" revaluation | Joining delayed | HAVE: `src/app/dashboard/revaluation` |
| 2.5 Supplementary / instant exam for final-semester failures | CoE, student | Many autonomous colleges hold an "instant" or supplementary exam within a month so final-year students do not lose a year | Jun-Aug | Supp registration, fee | Student with one backlog from semester 3 still pending: three attempts left, gets angry at "batch graduated without me" | Student becomes "completed but not passed" | HAVE: `0155_supplementary.sql`; status "completed_pending" for those whose studies are over but backlogs remain `0620_student_status_foundation.sql` |
| 2.6 Affiliated college: university results imported | Exam cell, university | University declares results; college imports | After university declares | University result file | University delays by months; errors in name or marks need a university correction form | Everything below waits | HAVE: import of university results `0172_transcripts_affiliation.sql`, page `src/app/dashboard/university/page.tsx` |

Differs: **School**: board result (May); school only distributes marksheets. **University**: same as autonomous, with the university's own CoE.

---

## 3. Credit completion check (degree audit)

| Step | Who | What | When | Data / documents | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 3.1 Graduation rules per programme | Academic council, registrar | Total credits (e.g. 160), minimum CGPA, credit categories (core, PE, OE, MOOC, AEC/SEC/VAC under NEP), compulsory courses | Set at admission (regulations of the batch) | Regulations, scheme | Rules change mid-batch; older batches keep theirs | Wrong eligibility | HAVE: `graduation_rule`, categories, compulsory courses in `0480_degree_audit.sql`; CBCS/MOOC/open elective `0483_degree_audit_cbcs.sql` |
| 3.2 All courses passed, no active backlogs | CoE | Latest attempt per course, W counts as backlog | After final + supp results | Course results | Student who passed a course on improvement exam: best/latest attempt rule | Not eligible | HAVE: `app.degree_audit_rows` in `0480_degree_audit.sql` |
| 3.3 Mandatory / audit courses (Environmental Studies, Constitution, Indian Knowledge System, induction) | CoE, HoD | Pass/Satisfactory needed, no credits | Through the programme | Audit course status | Often forgotten until the last semester | Degree held | PARTIAL: "extra compulsory courses" in the rule (`graduation_rule_course`, `0480_...`); no separate pass/satisfactory non-credit course type checked |
| 3.4 NCC / NSS / sports / extension activity credits | NCC officer, NSS programme officer, sports | Certificate, hours, credits (many universities require 2 credits or 120 NSS hours) | Years 1-3 | Activity hours, certificates | Student claims NSS hours without logbook; NCC "B/C certificate" exams | Credits short | PARTIAL: only a per-student tick in `graduation_extra_status` (`0480_...`); no NCC/NSS module or hours log (no hits for NCC/NSS in migrations) |
| 3.5 MOOC / SWAYAM credits transferred | Student, MOOC coordinator, CoE | NPTEL/SWAYAM certificate, credits mapped (UGC limit 40% per semester) | Before final results | MOOC certificate | Certificate arrives after results; credits mapped late | Short of credits | HAVE: external credits `0470_cbcs_registration.sql`, 40% warning `0637_...`, counted in audit `0483_...` |
| 3.6 ABC credits reconciled | CoE | Credits in the Academic Bank of Credits match the college record (ABC = APAAR number) | Each semester; final close at graduation | ABC/APAAR ID, credit file | Many students never created an ABC ID; wrong ID typed | Credits not portable; NAD/DigiLocker mismatch | PARTIAL: APAAR/ABC ID captured with checks (`src/components/details/my-details-form.tsx`, unique per institution `0076_apaar_unique_per_institution.sql`); credit list CSV for upload `public.abc_credit_export` (`0470_cbcs_registration.sql`). MISSING: direct ABC upload, "closing" of credits / redemption for the degree, mismatch report |
| 3.7 Eligibility list for the degree | Registrar, CoE | "Eligible / Not eligible + reason" list for the batch | After supp results | Audit result per student | Late corrections (a missing internal mark found) re-run the audit | Convocation roll wrong | HAVE: `public.degree_audit(batch)`, staff screen `src/components/graduation/audit-panel.tsx` |
| 3.8 Exit option under NEP (certificate after 1 yr, diploma after 2, degree after 3, honours after 4) | Student, registrar | Student chooses to exit with a 3-year degree instead of 4-year honours | End of year 3 or 4 | Exit application | Students decide at the last minute after a job offer | Wrong certificate issued | HAVE (optional per programme, 10 Dec): exits per year with their own award title, the audit title follows honours / research / minor, the student sees the award they qualify for now (`0956_nep_tracks.sql`) |

Differs: **School**: no credits; board pass/fail. **University**: same, plus PhD/PG rules.

---

## 4. No-dues clearance (every department)

The real thing is a paper "no-dues form" with 8-12 signatures. Students run around for 2-5 days; departments sit on it; the last signature (accounts) is the hardest.

| Step | Who signs / clears | What blocks | When | Data | Decisions & exceptions (real behaviour) | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 4.1 Clearance opened for the batch | Registrar | — | Right after the last exam | List of students, closing date | Some students leave campus the day of the last exam and never come back for no-dues | Certificates held; caution money unclaimed | HAVE: `public.open_clearance` in `0481_graduation_clearance.sql` (office side in CT, pre-7 Dec) |
| 4.2 Library | Librarian | Books not returned, unpaid fines, **lost books** (charged at replacement cost + processing) | Before leaving | Loans, fines | A book issued in year 1 is "found" only now; student claims they returned it; book lost, student pays cost or buys a copy | TC/provisional held | HAVE: automatic due from open loans and fines (`app.student_open_dues`, `0481_...` / set-based `0486_graduation_review.sql`); lost-book handling in Operations library (`0318_ops_library.sql`) |
| 4.3 Hostel and mess | Warden, mess manager | Room not vacated, room damage, mess bill, keys, furniture | On vacating | Room inventory, mess bill | Students leave luggage "for a week"; damage found after they left; mess bill for the last month not yet posted | Deposit adjusted or held | HAVE: automatic (room not vacated, mess bills) `0481_...`; stay ends on graduation `0656_ops_on_student_exit.sql`. PARTIAL: room damage charge is manual (department marks "due" with amount) |
| 4.4 Accounts (fees) | Accounts | Unpaid fees, fines, scholarship share that the government did not pay, loan-linked amounts | Last | Fee ledger | The scholarship never came: does the student pay it? Policy varies. Education loan banks ask for no-dues for the final disbursement. Fees owed block every certificate | All certificates held (legally, original documents taken at admission must still be returned: UGC 2018 / AICTE rules forbid holding original certificates for fees) | HAVE: automatic from unpaid invoices `0481_...`; unpaid future bills cancelled on leaving `0644_fees_student_exit.sql`. WRONG PRODUCT by new rule (accounts work belongs in Eternity Finance) |
| 4.5 Laboratories | Each lab in-charge / HoD | Broken glassware, equipment, unreturned kits | Before leaving | Breakage register | Breakage register on paper; HoD signs for all labs | Small amounts, often waived | PARTIAL: department "Laboratories" marked by HoD (`seed_clearance_depts`, `0481_...`), no breakage register source (manual amount) |
| 4.6 Sports | Sports officer | Kit, jerseys, equipment | Before leaving | Issue register | Kit "lost" on tours | Small | PARTIAL: department exists, nobody assigned by default (`access_types '{}'` in `0481_...`), no sports issue register |
| 4.7 Exam cell | CoE | Malpractice open, revaluation pending, scripts in valuation | After results | — | — | Convocation hold | HAVE: automatic `0481_...`; convocation hold `0637_...` |
| 4.8 Placement cell | TPO | Unsigned placement undertaking, offer accepted but not joined (reneging), placement fee, ID card | Before leaving | Offer status | Student reneged on an offer; college debars from future help; some colleges hold the certificate (not lawful) | Strained company relations | MISSING as a default department (institution can add one manually; no link to Placement offer status) |
| 4.9 Transport | Transport office | Bus pass, unpaid transport fee | Before leaving | Rider list | — | — | PARTIAL: rider switched off on leaving `0656_...`; transport fee counts under fees if billed; no transport department in the clearance by default |
| 4.10 Department (HoD) | HoD | Project report copy submitted, lab records, department library | Before leaving | — | — | — | PARTIAL: institution can add departments (`clearance_dept`), all manual |
| 4.11 ID card returned | Office / security | ID card | Last day | — | Rarely collected; card kept as souvenir | Misuse risk | PARTIAL: ID card leaver reason `0831_id_card_leaver_reason.sql`; no "returned" tick in clearance |
| 4.12 Student sees what is pending | Student | One screen: who has cleared, what is due, how much | Daily during the drive | — | Students otherwise queue in every office | — | HAVE: `public.student_clearance`, `src/components/graduation/student-graduation.tsx` |
| 4.13 Paying the dues found | Student | Pay library fine / damage / mess bill online | Same day | Receipt | Department marks due with amount, but the amount does not become a fee bill automatically | Student must go to the counter | PARTIAL: due amount is only a note on the clearance row; no bill raised from it (would be Finance) |
| 4.14 Student left without clearing | Registrar | Graduate gone home, dues open | Months later | — | Real: 10-20% of a batch. They return only when they need a certificate (job joining, visa) | Certificates held until paid; deposits sit unclaimed | PARTIAL: clearance stays "due"; transcript desk blocks issue while overdue fees exist (`0187_records_university_review.sql`); no reminder to the graduate after they leave |
| 4.15 Parent's role | Parent | Usually none in colleges; parents of hostellers come to collect luggage and pay | — | — | — | — | HAVE (by design parents not involved, `0481_...` header) |

Differs: **School**: no-dues before TC (library, fees, sports); in our product the TC path has its own check (`0175` campus transfer, per `0481` header); build-later item 20 "single-window no-dues outside graduation" in `eternity-plans/build-later.md`. **University**: more departments (central library, department library, hostels of several types).

---

## 5. Final fee settlement and deposit refunds

| Step | Who | What | When | Data | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 5.1 Final account statement | Accounts | Everything billed, paid, scholarship received, excess paid | After no-dues | Ledger | Scholarship credited after the student left: refund to student or adjust? | Disputes | HAVE: student ledger in fees (CT fees pages; Finance via link). WRONG PRODUCT by new rule |
| 5.2 Caution / security deposit refund (library, hostel, lab, college) | Student asks; accounts pays after no-dues | Refund form with bank details (cancelled cheque), minus dues | 1-3 months after leaving | Refund application, bank details | Student never applies: deposits unclaimed for years (colleges move them to income after a notice period). Wrong bank account, account closed | Unclaimed liability in the books | PARTIAL: deposit heads are tracked as a liability (`fees.fee_head.is_deposit`, `0670_link_fees_handoff.sql`) and returned in full in refund quotes (`0649_fee_refund_policy.sql`); MISSING: a graduation refund run (deposit minus clearance dues, bank details from the student, unclaimed-deposit report) |
| 5.3 Unpaid future bills cancelled | Accounts | Bills raised for a semester that will not happen | On leaving | — | — | Wrong dues shown | HAVE: `0644_fees_student_exit.sql` |
| 5.4 Loan no-dues / interest certificate | Student, accounts | Bank needs fee paid certificate, course completion letter for moratorium | After results | Letter | Asked repeatedly for income tax (80E) | Bank delays | MISSING: no letter request type tied to fees (could be a Desk request type) |

---

## 6. Certificates and documents

| Step | Who | What | When | Data | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 6.1 Name / DOB / parent name correction | Student (with Class 10 marksheet, gazette/affidavit), registrar, university | Correct before anything is printed | Ideally year 1; in reality noticed when the provisional or degree is printed | Class 10 certificate, Aadhaar, affidavit, gazette notification for change of name | Spelling differs between Aadhaar, Class 10 and college record; after marriage a graduate wants a new surname (not allowed on the degree; only with a gazette, and the degree keeps the old name). University charges a correction fee and takes months | Degree reprinted; visa and background checks fail on mismatches | PARTIAL: students can see their record (`src/app/dashboard/details/actions.ts`), staff edit it; issued certificates freeze their content (`0085_certificates.sql`). MISSING: a correction request with proof, approval and a "name as printed on certificates" lock before printing; name history |
| 6.2 Consolidated marksheet / grade card | CoE | All semesters on one sheet, CGPA, class | With final results | Results | Errors found here (a course title wrong) | Joining delayed | HAVE: transcript with grades, SGPA/CGPA and QR (`src/app/dashboard/transcripts/page.tsx`, `0172_transcripts_affiliation.sql`) |
| 6.3 Provisional degree certificate (PDC) | CoE / registrar (or university) | "Has passed and is eligible for the degree", valid until the degree comes | 1-4 weeks after results | Eligible list, no-dues | Fees owed: held. Needed for job joining, PG admission | Lose a job or admission | HAVE (as uploaded file): kind `provisional_degree` `0623_certificate_kinds.sql`, register `src/app/dashboard/students/[id]/certificates/actions.ts`. Certificates are made outside CT and uploaded (owner 27 Nov, `0088_certificates_uploaded_only.sql`); no check that the student is eligible / cleared before upload |
| 6.4 Transfer certificate (TC) / leaving certificate | Registrar / principal | Left the college on date, reason, conduct | After no-dues | TC register number | "Duplicate TC" when lost (affidavit, FIR) | Next admission blocked | HAVE: `0085_certificates.sql`, duplicates allowed for uploaded ones `0088_...` |
| 6.5 Character / conduct certificate | Principal / HoD | Good conduct during the course | On request | — | Asked for visa and police verification | — | PARTIAL: "character" kind exists (`src/core/certificates.ts`); conduct certificate not a separate kind (often the same thing) |
| 6.6 Medium of instruction (MOI) certificate | Registrar | "Taught in English" for study abroad (needed instead of IELTS by some universities) | On request, years later | — | Very common request from alumni going abroad | — | MISSING (no kind; could be a bonafide-style upload) |
| 6.7 Rank / medal certificate | CoE, university | University rank, gold medal, college topper | At convocation | Rank list | Ties, re-ranking after revaluation | — | PARTIAL: ranks, medals, class/division computed on the convocation roll (`0482_convocation.sql`, re-rank `0486_graduation_review.sql`); no certificate kind |
| 6.8 Migration certificate | **University** (college forwards application) | Allows joining another university | On request, after results | Application, fee | Students in other states need it in weeks; university takes months | Admission elsewhere held | HAVE (upload): kind `migration` `0623_certificate_kinds.sql`. MISSING: application to the university and tracking |
| 6.9 Degree certificate | **University** | The degree itself, printed with security features, often only after convocation | 6-18 months after results | Convocation list | Degree "in absentia" posted or collected; graduates never collect it (piles of uncollected degrees for 10+ years) | Lost for verification; graduate later pays for duplicate | MISSING: no "degree" certificate kind or register of printed / collected / posted / uncollected degrees (convocation has attendance only, `0482_...`). For a **university** customer this is core |
| 6.10 Certificates collected or posted | Registrar | Handing over with signature, or speed post | After issue | Collection register | Graduate authorises someone (letter + ID); posted to old address and returned | Re-dispatch | PARTIAL: transcripts have delivery (collect/post/courier/email) and address (`0187_records_university_review.sql`); other certificates no collection/dispatch record |
| 6.11 Original documents returned | Registrar | Class 10/12 originals and TC taken at admission | On leaving | Documents register | Must be returned even if fees are owed (UGC/AICTE) | Legal complaint | MISSING: no register of originals held / returned (also a chapter 1 item) |

Differs: **School**: TC (CBSE Annexure / state leaving certificate) and character certificate; HAVE `0085_certificates.sql` with `tc_format`. **University**: issues the degree, migration and PDC itself, so 6.3, 6.8, 6.9 are the university's own work.

---

## 7. Convocation

| Step | Who | What | When | Data | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 7.1 Convocation announced | University (and college for a graduation day) | Date, chief guest, venue | Fixed by the university; often a year after results | Notice | Postponed for the chief guest | Degrees wait | HAVE: `0482_convocation.sql` (title, date, venue, choose-by date) |
| 7.2 Roll of eligible graduates | Registrar, CoE | Eligible from the audit AND every clearance cleared, no malpractice / withheld result | Before registration | Audit, clearance | Rebuilding the roll after a late fine keeps a student off | Wrong names on stage | HAVE: `build_convocation_roll` `0482_...` with re-check of dues `0486_...`, holds `0637_...` |
| 7.3 Registration and convocation fee | Graduate | Register online, pay fee (Rs 500-3,000), choose in person or in absentia, guest passes, gown | 4-8 weeks before | Form, fee receipt, photo, ID | Half register in the last two days; graduates abroad choose in absentia | Not on the stage list; degree posted later | PARTIAL: in person / in absentia choice by the student (`set_convocation_attendance`, `src/components/graduation/attendance-choice.tsx`); MISSING: convocation fee bill, gown booking, guest passes, photo/ID for the stage |
| 7.4 Ranks, medals, class / division | CoE | Gold/silver/bronze per programme, first-attempt rule | With the roll | CGPA | Ties share a rank | Disputes | HAVE: `app.convocation_order` `0482_...` |
| 7.5 Seating, rehearsal, stage order | Registrar, events | Seat numbers by programme and rank, rehearsal the day before | Week before | Seat list | No-shows at rehearsal | Confusion | HAVE: seat numbers on the roll and CSV (`convocation_roll`, `0482_...`); rehearsal attendance MISSING |
| 7.6 Convocation day | Everyone | Degrees handed over; parents attend | Day | — | Graduates who did not register turn up | — | PARTIAL: no check-in / degree handed-over tick (Alumni has event check-in `apps/alumni/src/app/(app)/office/checkin/page.tsx`, not linked) |
| 7.7 Marked graduated | Registrar | Status becomes alumni; record flows to the Alumni product | After the day | — | A wrong student on the roll: undone within 30 days; degree revoked for fraud by order | — | HAVE: `mark_convocation_graduated` `0482_...`, withdraw/revoke `0622_leaving_conditions.sql`, link to Alumni `0574_link_alumni_graduates.sql` |

Differs: **School**: farewell, no convocation. **University**: single big convocation for all affiliated colleges; our model is per institution (an affiliated college would only supply the roll).

---

## 8. DigiLocker / NAD, ABC and APAAR

| Step | Who | What | When | Data | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 8.1 Academic awards uploaded to NAD (National Academic Depository, through DigiLocker) | University / autonomous college (registered as an issuer) | Marksheets and degrees uploaded in the NAD format, tied to APAAR/ABC ID or Aadhaar | UGC wants it soon after results and for every degree | Award data file + PDFs | Students without APAAR/ABC ID or with mismatched names cannot be matched | Graduates cannot pull certificates; UGC compliance gap | MISSING (only mentions in `docs/strategy/erp-blueprint.md`) |
| 8.2 Graduate pulls documents into DigiLocker | Graduate | Uses DigiLocker app | Any time | — | — | — | MISSING (depends on 8.1) |
| 8.3 ABC credit close / redemption for the degree | CoE | Credits redeemed for the award so they cannot be used twice | At degree | ABC ID, credits | — | Double use of credits | MISSING (CSV export only: `public.abc_credit_export`, `0470_cbcs_registration.sql`) |
| 8.4 APAAR carried forward | Student | Same lifelong APAAR from school to college | Whole life | APAAR ID | Wrong ID typed at admission | Mismatch | HAVE: capture with format check `src/app/dashboard/details/actions.ts` |

---

## 9. Verification requests, transcripts years later

| Step | Who | What | When | Data | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 9.1 Transcript request by a former student | Graduate | Number of copies, purpose (WES, ECE, IQAS, foreign university), sealed envelope, delivery | 1-15 years later | Request, fee, ID proof, sometimes a WES reference number | Graduate abroad cannot visit; pays online; asks for a scan by email; old records from before the software (manual registers) | Admission/immigration deadline missed | HAVE: requests with copies, purpose, sealed, delivery and address, fee bill, no-dues check, for former students (`0183_records.sql`, `0187_records_university_review.sql`, `src/app/dashboard/transcripts/page.tsx`). PARTIAL: how a graduate (status alumni) signs in to ask is not clear in the code; the Alumni portal's "Requests" go to the alumni office through Desk (`apps/alumni/src/app/(app)/requests/page.tsx`), not to the exam cell's transcript desk |
| 9.2 WES / ECE sealed transcript sent directly | CoE | Sealed, signed across the flap, sent by the institution to WES with the reference number | 2-6 weeks | WES form, reference no. | WES rejects for missing grading scale or wrong envelope | Evaluation delayed months | PARTIAL: sealed and courier fields exist; no WES reference number, grading-scale letter or dispatch tracking (AWB) |
| 9.3 Degree verification for employers / background-check agencies (AuthBridge, First Advantage, HireRight) | Agency asks the registrar; registrar confirms | "Is this degree genuine?" with a fee (Rs 500-2,000, foreign USD 25-50) | Any time; volume grows with placements | Copy of degree, consent of the candidate | Agencies email many offices; requests lost; fake degrees found | Graduate's job offer held | PARTIAL: public QR check for issued certificates and transcripts (`0085_certificates.sql`, verify page base in `src/app/dashboard/transcripts/page.tsx`). MISSING: paid third-party verification request intake (agency, consent, fee, reply letter, turnaround) — fits Eternity Desk |
| 9.4 Duplicate certificate when lost | Graduate | Affidavit, FIR / police report, newspaper ad, fee | Years later | Proof | Common for degrees and TCs | — | PARTIAL: duplicates of uploaded certificates allowed (`0088_...`); no duplicate-request flow with proofs |
| 9.5 Old records (before CampusTwin) | Registrar | Paper tabulation registers | Years later | Scanned registers | Graduates from 1995 ask for transcripts | Manual work | PARTIAL: certificate register import (`src/components/manage/students/certificate-register-upload.tsx`); no historical results import for transcripts |

---

## 10. Placement closure and outcomes for NIRF / NAAC / NBA

| Step | Who | What | When | Data | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 10.1 Offer accepted / declined | Student, TPO | Accept by date; one-offer policy | During placement season | Offer letter | Student sits on two offers, reneges on one | Debarred from further drives | HAVE: Eternity Placement `0408_plc_offers_ppo_internships.sql` (accept/decline/expire/revoke), follow-ups `0440_plc_g_offer_followups.sql` |
| 10.2 Joining confirmed | TPO, student | Joining letter / first payslip | Jul-Dec after graduation | Joining proof | Company delays onboarding by 6-12 months (IT firms); offer revoked | Placement % falls | HAVE: offer status joined / reneged `0408_...` |
| 10.3 Higher studies, entrepreneurship, competitive exams | TPO / IQAC | Admission letters (MS, MBA, M.Tech), GATE/CAT/GRE scores | Jun-Dec | Proofs | Students do not send proofs; data collected by phone and WhatsApp | NIRF GO score lower; NAAC 5.2.2 / 5.2.3 weak | HAVE: `plc.outcome`, `plc.exam_qualification` `0409_plc_reports_nirf_naac.sql` |
| 10.4 Only verified figures count | IQAC | Proof for each placed / higher-study student (NIRF asks for median salary of verified) | NIRF data capturing (Nov-Feb) | Offer letters seen | Unverified counted separately | Ranking penalties for wrong data | HAVE: `0611_link_nirf_verified.sql`, shown in CT accreditation via `0591_link_placement_nirf.sql` |
| 10.5 Students not completed (backlogs) left out of "graduating" | IQAC | NIRF counts only those who graduated in minimum time | — | — | — | Wrong % | HAVE: `0676_link_placement_years_pending.sql` |
| 10.6 Three-year tracking (NIRF asks for 3 batches) | IQAC, alumni office | Each year update where the batch is | Yearly | — | Graduates unreachable after the first job change | Data gaps | PARTIAL: Placement keeps outcomes; Alumni has employment reports and career tracer survey (`0370_alum_news_surveys_chat.sql`, `apps/alumni/src/app/(app)/office/reports/page.tsx`); no automatic hand-off of Alumni's employment updates back into Placement outcomes |

---

## 11. Exit feedback and outcome attainment

| Step | Who | What | When | Data | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 11.1 Programme exit survey (graduate attributes / PO-wise) | IQAC, HoD; final-year students answer | Likert ratings per PO/PSO | Last 2 weeks of the final semester (before students vanish) | Survey | Response rate falls to 20% if sent after exams; often made compulsory before no-dues | NBA SAR / NAAC 1.4 weak | HAVE: programme exit surveys `0491_obe_surveys_attainment.sql`, `src/app/dashboard/outcomes/surveys`. PARTIAL: not linked as a clearance step |
| 11.2 Alumni and employer surveys | IQAC via alumni office | PO ratings from alumni (1-3 years out) and employers | Yearly | Survey | Few employers answer | Indirect attainment missing | HAVE: public links / invites `0491_...`; sent through Alumni to that programme's alumni `0592_link_alumni_surveys.sql`, `0610_link_survey_programme.sql` |
| 11.3 PO attainment, NBA SAR, NAAC criterion 1.4 / 2.6 | IQAC | Direct + indirect attainment | Yearly | — | — | — | HAVE: `0270_accreditation.sql`, `0491_...` |
| 11.4 Feedback on curriculum (NAAC 1.4.1, from students, teachers, employers, alumni) | IQAC | Feedback collected, analysed, action taken report | Yearly | — | — | — | PARTIAL: surveys exist; action-taken report not seen |

---

## 12. Becoming an alumnus

| Step | Who | What | When | Data | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 12.1 Consent to share contact with the alumni office | Student | Personal email and phone (college email will be closed) | Before leaving | Consent (DPDP) | Default not shared; most students never tick it | Graduates unreachable | HAVE: `acad.student_alumni_share` in `0574_link_alumni_graduates.sql`, page `src/app/dashboard/portfolio/alumni-share.tsx`, minors and withdrawal `0615_link_alumni_consent.sql`. Risk: default off means most records arrive without contact |
| 12.2 Graduate record created in the Alumni product | System, alumni office verifies | Name, roll no., programme, batch, campus | On "mark graduated" | — | Students with backlogs (completed_pending) not sent until they pass | — | HAVE: `0574_link_alumni_graduates.sql`, verification queue `apps/alumni/src/app/(app)/office/verification/page.tsx` |
| 12.3 Alumni portal sign-up / claim | Graduate | Claim the record, verify (code, proof document), set profile | Any time | Proof | Duplicate records (signed up themselves + imported), merged by office | — | HAVE: claims, proofs, duplicates, merge `0364_alum_verification_import.sql` |
| 12.4 College email closed, personal email moved | IT, graduate | College Google/Microsoft account closed after 6-12 months | After graduation | — | Graduates lose access to DigiLocker linked email, placement offers | — | MISSING (no account-closure schedule for graduates; not seen in code) |
| 12.5 Alumni association membership | Association (registered society) | Life membership fee, member ID card | At graduation (often bundled in final fee) or later | Receipt | Fee collected but members never activated | — | HAVE: membership `apps/alumni/src/app/(app)/giving/membership/page.tsx`, association details `0371_alum_reports_naac.sql`, ID card `apps/alumni/src/app/(app)/card/page.tsx` |
| 12.6 Directory, chapters, groups, messages | Alumni | Find batchmates by city/company | Ongoing | Privacy settings | — | — | HAVE: `0363_alum_profile_directory.sql`, `0365_alum_chapters_groups.sql` |
| 12.7 Mentoring juniors, referrals | Alumni mentors, current students | Mentor pairs, referral offers to the placement office | Ongoing | — | Few mentors stay active | — | HAVE: `0367_alum_jobs_mentoring.sql` (students can be mentees), referrals to Placement `0593_link_alumni_referrals.sql` |
| 12.8 Events (reunion, alumni meet, guest lectures) | Alumni office | RSVP, tickets, check-in | Yearly | — | — | NAAC counts meetings and lectures | HAVE: `0366_alum_events_tickets.sql`, NAAC 5.4 pack `0371_...` |
| 12.9 Giving / donations | Alumni, alumni office, accounts | Campaigns, 80G receipts, FCRA rules for foreign money | Ongoing | PAN, receipts | Cash above Rs 2,000 not 80G; foreign donation without FCRA refused | — | HAVE: `0057_alumni.sql`, `0368_alum_giving_gateway.sql`, `0369_alum_pledges_receipts.sql` |
| 12.10 Employment / higher-study updates | Alumni | Update job, company, city, higher studies | Yearly prompt | — | Unreachable alumni: 40-60% after 5 years | NIRF/NAAC gaps | HAVE: reports "Work and studies" in `apps/alumni/src/app/(app)/office/reports/page.tsx`, career tracer survey `0370_...` |
| 12.11 Alumni contribution for NAAC 5.4.1 | Alumni office, IQAC | Contribution in cash/kind per year with proofs, band | Yearly | Proofs | — | — | HAVE: `alum.contribution`, `alum.naac_band`, `alum.naac_54` in `0371_...` |
| 12.12 Alumni asking the college for documents | Alumni | Transcript, MOI, verification | Years later | — | See section 9 | — | PARTIAL: Alumni → Desk requests reach the alumni office only (`apps/alumni/src/app/(app)/requests/page.tsx`); no hand-over to the CT transcript desk |
| 12.13 Graduates with backlogs after the batch left | Student (completed_pending), CoE | Keep appearing in supplementary exams for the allowed years (often max duration = 2n years) | Up to 4 more years | — | Graduate passes 3 years later; record must then flow to degree audit, convocation of a later year, alumni | Degree delayed | HAVE: status completed_pending `0620_student_status_foundation.sql`; PARTIAL: maximum duration (2n years) expiry not seen; a later convocation must pick them up from a different batch (batch = class in a year, `0480_...`) |

Differs: **School**: alumni association less formal; no NIRF. **University**: one alumni body for all campuses (chapters per campus).

---

## 13. Who owns what (product fit)

| Work | Belongs in | Where it is today |
|---|---|---|
| Student sees degree audit, clearance, convocation choice, consent | CampusTwin | CT `/dashboard/graduation` (right) |
| Exit survey answers | CampusTwin | CT outcomes surveys (right) |
| Degree audit rules, eligibility (CoE/registrar academic work) | CampusTwin (academic office) | CT (right, academic) |
| Clearance marking by library, hostel, accounts, sports | Operations (library, hostel), Finance (accounts) | CT clearance board, pre-7 Dec: WRONG PRODUCT by the new rule, ask owner |
| Certificate register (TC, PDC, migration, character) | Desk or an office product | CT students/[id]/certificates, pre-7 Dec: WRONG PRODUCT by the new rule, ask owner |
| Transcript desk | Exam cell (CT) with fees via Finance | CT (acceptable; exam cell is academic) |
| Deposit refunds, final settlement | Finance | CT fees pages + Finance link (fee merge plan) |
| Placement closure, NIRF placement data | Placement | Placement (right) |
| Alumni everything | Alumni | Alumni (right) |
| Third-party verification requests, MOI/duplicate requests | Desk | Missing |

---

## Gaps in our product, ranked

| Rank | Gap | Why it matters (real life) | Suggested home |
|---|---|---|---|
| 1 | **NAD / DigiLocker upload** of marksheets and degrees (MISSING) | UGC mandate for degree-awarding bodies; graduates expect certificates in DigiLocker; autonomous colleges and universities are issuers | CT (exam cell) |
| 2 | **Degree certificate register**: printed, collected, posted, returned, uncollected for years; duplicate degree (MISSING) | Core for a university customer; piles of uncollected degrees; duplicates years later | CT exam cell / registrar (or Desk) |
| 3 | **Graduates asking for documents years later**: one clear route from a former student / alumnus to the exam cell's transcript desk, plus MOI, duplicate and WES requests with fee and dispatch tracking (PARTIAL) | The single most common post-graduation request; alumni no longer have a working student login | CT transcript desk + Alumni/Desk hand-over |
| 4 | **Third-party verification requests** (employers, BGV agencies, foreign universities) with consent, fee, reply letter and turnaround (MISSING; QR check exists) | Volume rises with every placed batch; lost emails delay job offers | Desk |
| 5 | **Name / DOB correction request with proof and a lock before printing** (MISSING) | Last-minute mismatches between Aadhaar, Class 10 and college record break degrees, visas and background checks | CT (student asks) + registrar approval |
| 6 | **Deposit refund run at graduation**: deposit minus clearance dues, student bank details, unclaimed-deposit report (PARTIAL) | Caution money unclaimed for years sits as a liability | Finance |
| 7 | **Clearance gaps**: no Placement or Transport department by default; due amounts do not become bills; no reminders to graduates who left; ID card and original-documents return not tracked (PARTIAL) | 10-20% leave without clearing; students still queue at counters to pay | Operations / Finance / Placement links |
| 8 | **Project management**: group, title, guide, reviews, report upload, plagiarism %, external viva appointment (MISSING) | Every final-year UG/PG student; NAAC asks about plagiarism policy | CT (faculty/student) |
| 9 | **ABC credit close / direct upload and NEP exit-with-award choice** (PARTIAL: CSV only; one degree title per programme) | NEP multiple exits and credit portability | CT exam cell |
| 10 | **NCC / NSS / extension credits and audit (non-credit) courses** as data, not a manual tick (PARTIAL) | Mandatory in many universities; often found missing at the last moment | CT |
| 11 | **Convocation registration fee, gown, guest passes, check-in / degree handed over** (PARTIAL) | Convocation is a big event; Alumni already has ticketing and check-in that could be reused | CT roll + Alumni events link |
| 12 | **Early credit-gap warning** at final-semester registration (PARTIAL) | Saves a semester for students short of credits | CT |
| 13 | **Rank / medal certificate and MOI as certificate kinds** (PARTIAL/MISSING) | Frequent requests | CT register (or Desk) |
| 14 | **Alumni contact consent defaults off**: most graduate records arrive without email/phone (PARTIAL by design) | Alumni office cannot reach the batch; NIRF/NAAC tracking suffers. Consider asking at exit survey / clearance time | CT (prompt at clearance) |
| 15 | **Maximum duration (2n years) expiry for completed_pending students** and picking them into a later convocation (PARTIAL) | Backlog graduates years later | CT |
| 16 | **Alumni employment updates flowing back into Placement outcomes** for 3-year NIRF tracking (PARTIAL) | Avoids double data collection | Alumni → Placement link |
| 17 | **Office screens in CT** (clearance board marking, certificate register) vs the 7 Dec rule (WRONG PRODUCT, owner to decide) | Product boundary | Owner decision |
