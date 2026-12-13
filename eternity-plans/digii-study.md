# Digii (digiicampus.com) — competitor study, 10 Dec 2026

Bengaluru; formerly CollPoll (renamed Aug 2023). ~20 staff, $2.2M raised (2021). Universities and colleges only — no schools.
Claims 175–200+ institutions, 5 lakh users, ₹3,200 cr fees managed; clients include IIT Madras, BITS Pilani, ISB, Shiv Nadar,
NLSIU, MICA, Chitkara, VIT Bangalore. Mobile app "Collpoll": 5 lakh+ downloads, ~4.5 rating. No public pricing (demo-led).
Source: their website only (29 pages read 10 Dec); not verified against the product.

## What they sell (one platform, not separate products)
- Admissions: applicant bulk upload, quota-level forms, merit rules, scholarship mapping, offer letters, fee from offer stage, CRM by API.
- Academics: core/elective/audit/zero-credit courses, cluster rules, trimester/yearly terms, CGPA/attendance progression rules, edits logged.
- LMS: lesson plans from timetable, topic outcomes, Bloom's levels, Turnitin, quizzes with question bank, graded discussions, grade book, Zoom/Teams/Meet.
- OBE: POs/PSOs/COs/topic outcomes, CO–PO mapping, attainment reports.
- PhD management: supervisor allocation by workload, RAC reviews, thesis with plagiarism check, examiners, viva, e-signature reviews.
- Exams: eligibility (attendance/fees/internals), exam fee, no-dues, question bank, multi-set papers, seating, invigilators, hall tickets,
  grading, GPA/CGPA, transcripts, re-evaluation/re-exam, AI proctoring (claimed). No OMR mentioned.
- Finance: fee plans, waivers, penalties (flat/%/per day), instalments, gateways per programme year with charge shown, offline payments,
  receipts, parent payment; Tally/Zoho Books/Oracle export; education loans (GrayQuest, Eduvnz).
- HR: records, selfie+geofence / biometric / RFID attendance, leave, payroll, slot planning on leave, staff e-portfolio, QR certificates.
- Hostel: rooms, room choice by preference, biometric attendance, gate pass with parent approval (IVR), 100+ service workflows.
- Placement: organisations, opportunities with eligibility, applications via app, reports, e-portfolio.
- Procurement & assets: requests, price-range approvals, quotes, PO, GRN, assets auto-created; asset allotment (no QR tagging mentioned).
- Venue booking: buildings→rooms, calendar, clash detection, waitlist, timetable/exam holds, recurring, add IT/housekeeping needs.
- Mess: menus, QR/OTP meal coupons, meal counts for vendor billing.
- Committee management: committees/sub-committees, tenure, meetings, agendas, minutes, action owners.
- Communication: targeted e-notices, social feed, polls, events with registration/payment/attendance; SMS, email, in-app, Exotel IVR.
- "1000+ workflows" help centre: custom request forms, multi-department approvals, anti-ragging/women's/harassment grievances
  (UGC/AICTE claimed), certificates, ID reissue, equipment booking.
- Parent app: multiple wards, attendance, results, gate-pass approval, fee payment, skip-class alerts.
- System of Intelligence: 100+ dashboards, self-serve analytics, natural-language questions over data.
- DigiiAI (Amazon Bedrock): auto-create OBE-aligned assessments; planned subjective auto-evaluation and tutoring.
- Integrations: 13 gateways, Tally/Zoho/Oracle, Turnitin, Koha, Exotel, Google/Microsoft SSO, biometric/RFID/face devices.
- Not mentioned: ABC/APAAR, DigiLocker, SWAYAM, NAD, WhatsApp, alumni, transport, NAAC criteria tooling (reports only).

## Versus Eternity / CampusTwin
- We are stronger on: schools; products sold separately; full Finance (books, groups, campus split) not just Tally export;
  Alumni; Transport; Desk; APAAR / SWAYAM; multi-campus group control and main admin.
- To check in our code / consider (owner to decide):
  1. Venue and room booking with clash detection and waitlist.
  2. Committee management (members, tenure, meetings, minutes, action items).
  3. PhD / research scholar management.
  4. Accounting export to Tally / Zoho Books for customers who keep their own books.
  5. Education-loan partners at fee payment (we have loan mode; partner hand-off?).
  6. Device integrations: biometric / RFID / face attendance; Koha library; Turnitin; Exotel IVR.
  7. Natural-language questions over data (AI last per roadmap).
  8. Mess QR/OTP meal coupons and meal counts for vendor billing.
  9. Their real moat is the mobile app with 5 lakh+ installs — our native app is still to come.

## Feature check against our code (10 Dec 2026)
Read-only check of CampusTwin (src/, supabase/migrations) and apps/finance, hr, desk, ops, alumni, placement, jobs.
HAVE = built; PARTIAL = built in part (what is missing said); MISSING = not found in code. Migration numbers are files in
supabase/migrations/. Edition noted where the code limits it. "Not found" means a search found nothing, not proof of absence.

### Admissions
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Applicant bulk upload | MISSING | Enquiries come from the apply page, office entry or Meritto; no applicant file import found (0510 imports students, not applicants) |
| Quota-level forms | MISSING | No reservation category / quota seats; seats are per class only (0112 admission_seat) |
| Merit rules | PARTIAL | Score + merit list with tie-breaks (0112 admission_merit); no weighted formula or category-wise merit |
| Scholarship mapping | PARTIAL | Scholarships exist in Finance (0846), applied after admission; not attached to an applicant/offer |
| Offer letters | HAVE | 0177_admissions_offers (offer no, expiry, auto waiting list, messages) |
| Fee from offer stage | PARTIAL | Application fee paid online at application (0177, 0864); admission/first fee bill at offer stage not found |
| CRM by API | HAVE | Meritto webhook connector (0345_meritto_connect, src/app/api/integrations/meritto) |
| Provisional admission | HAVE (extra) | 0624_provisional_admission |

### Academics
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Core / elective courses | HAVE | 0119 course kind core, elective, lab, aec, sec, vac, project (college/university) |
| Audit / zero-credit courses | PARTIAL | Credits may be 0 (0119 check 0-30); no "audit" course type or not-in-GPA flag found |
| Cluster / basket rules | PARTIAL | Credit categories at graduation (0480 degree audit), prerequisites, CBCS waitlist (0470); no elective basket "pick N from cluster" rule found |
| Trimester / yearly terms | MISSING | semester kind is odd / even / summer only (0119) |
| CGPA / attendance progression rules | PARTIAL | Graduation rules (min CGPA, no backlogs, 0480), attendance holds/condonation (0131, 0163), debar (0632); year-to-year progression rule not found |
| Edits logged | HAVE | audit_log (0065_school_admin, moved to audit schema in 0532) |

### LMS
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Lesson plans from timetable | PARTIAL | Syllabus units/topics and a lesson log per lecture (0199_lessons) record what was taught; no forward lesson plan generated from the timetable |
| Topic outcomes | MISSING | COs per course only (0270); no outcome per syllabus topic |
| Bloom's levels | HAVE | On COs (0270_accreditation, co.bloom), higher-ed only; not on individual questions |
| Turnitin / plagiarism | MISSING | Nothing found |
| Quizzes with question bank | HAVE | 0201_tests (shuffle), 0500_online_exam_core (test_bank_question, random picks) |
| Graded discussions | PARTIAL | Course board with "graded question" lock (0227_course_board); no marks for posts |
| Grade book | PARTIAL | Marks per assessment, homework marks (0043), CIA sign-off (0166); no single weighted grade book across assignments/quizzes |
| Zoom / Teams / Meet in classes | MISSING | No class video links; Meet/Teams exist only for HR interviews (0311) and alumni events (0366) |

### OBE (colleges and universities only)
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| POs / PSOs / COs | HAVE | 0270_accreditation |
| Topic outcomes | MISSING | see LMS |
| CO-PO mapping | HAVE | 0270, question-level CO parts and rubrics 0490_obe_depth |
| Attainment reports | HAVE | Direct + indirect (surveys), targets, action plans (0490, 0491_obe_surveys_attainment) |

### PhD management
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Supervisor allocation by workload | MISSING | Only programme level 'phd' (0119) and a PhD count for NAAC (0270) |
| RAC reviews | MISSING | not found |
| Thesis with plagiarism check | MISSING | Theses only as library material type (0847) |
| Examiners, viva | MISSING | not found |
| E-signature reviews | MISSING | not found |

### Exams
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Eligibility (attendance / fees / internals) | HAVE | Hall ticket withheld for attendance shortage or fee dues (0129_hall_tickets), debar (0632), CIA required before publish (0168) |
| Exam fee | HAVE | 0217_exam_registration (exam_fee, bill in Fees); supplementary fees 0155 |
| No-dues | PARTIAL | Department clearance at graduation (0481_graduation_clearance); before exams only fee dues are checked |
| Question bank | HAVE | 0500_online_exam_core |
| Multi-set papers | PARTIAL | Setter/moderator papers (0193); online tests shuffle/random picks (0201, 0500); no Set A/B/C printed papers |
| Seating, invigilators | HAVE | 0165_exam_cell_seating (higher-ed); 0845_exam_room |
| Hall tickets | HAVE | 0129_hall_tickets, 0698 per-paper debar |
| Grading, GPA / CGPA | HAVE | 0126_higher_ed_results |
| Transcripts | HAVE | 0172_transcripts_affiliation (QR check) |
| Re-evaluation / re-exam | HAVE | 0158 (revaluation), 0182 photocopy fee, 0155_supplementary |
| AI proctoring | PARTIAL | Browser monitoring: device, IP, location area, page leaves, timeline (0209_test_monitoring, 0820); no camera/AI |
| OMR | MISSING | (Digii does not have it either) |

### Finance
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Fee plans | HAVE | CampusTwin fees 0041 + Finance fee structures 0329_fin_fees |
| Waivers / concessions | HAVE | 0066, 0641_fee_bill_guards_waivers |
| Penalties flat / % / per day | PARTIAL | CampusTwin late fee once / per week / per month (0069); Finance flat / per_day (0329); a % late fee not found |
| Instalments | HAVE | 0066_fees_instalments_concessions |
| Gateways per programme year, charge shown | PARTIAL | 6 gateways + test (Razorpay, PayU, Cashfree, Easebuzz, CCAvenue, HDFC; 0864, 0226); gateway per programme/year and a convenience charge shown to the payer not found |
| Offline payments | HAVE | Cash/UPI/card/bank/cheque/loan modes (0071), cashier day close 0648 |
| Receipts | HAVE | 0067_receipt_numbers_per_school, apps/finance print/receipt |
| Parent payment | HAVE | 0098_online_payments, src/app/dashboard/fees |
| Tally export | HAVE | Tally XML (apps/finance/src/app/(app)/export/page.tsx) |
| Zoho Books / Oracle export | MISSING | Only Tally XML and full data export |
| Education loans (GrayQuest, Eduvanz) | PARTIAL | 'loan' payment mode + fee letters for loans (0071); no lender partner hand-off |

### HR (Eternity HR)
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Records | HAVE | 0275_hr_employee_master |
| Selfie + geofence attendance | MISSING | No selfie or location check found; web check-in and rotating gate QR codes exist (apps/hr attendance/qr, scan) |
| Biometric / RFID attendance | HAVE | Machine push (0308_hr_punch_devices, 0839_punch_queue); see (6) |
| Leave | HAVE | 0276_hr_attendance_leave |
| Payroll | HAVE | 0277_hr_payroll (+ statutory 0278, 0288) |
| Slot planning on leave | HAVE (school-first) | Substitution with free teachers suggested (0111_substitution); half-day link 0672 |
| Staff e-portfolio | PARTIAL | Faculty directory bio/qualifications/specialisation (0699, higher-ed); no publications/research portfolio |
| QR certificates | PARTIAL | Student certificates and ID cards carry a QR verify link (0085, 0089, src/app/verify); HR letters with QR not found |

### Hostel (Eternity Operations, all editions)
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Rooms | HAVE | 0117, 0202, 0315_ops_hostel |
| Room choice by preference | HAVE (10 Dec) | 0909 hostel booking: windows, room types, 1-3 choices + roommate in CampusTwin, auto/manual allotment, ranked waiting list with auto-promote, booking + hostel fee through ct_raise_bill |
| Biometric attendance | PARTIAL | Night roll by hand (0315 ops_hostel_mark_roll) and in/out log by ID-card scan; no machine link |
| Gate pass with parent approval | PARTIAL | Parent OK step for school students only (0650_ops_hostel_rules); colleges/universities have no parent step |
| Parent approval by IVR | MISSING | no IVR |
| 100+ service workflows | PARTIAL | Hostel complaints (0315), sick meals (0316), Desk request types and forms (0349); no ready library of 100+ |

### Placement (Eternity Placement)
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Organisations | HAVE | 0404_plc_company_crm |
| Opportunities with eligibility | HAVE | 0405_plc_jobs_eligibility, policy engine 0407 |
| Applications via app | PARTIAL | Student web portal (apps/placement s/applications); no native app |
| Reports | HAVE | 0409_plc_reports_nirf_naac |
| E-portfolio | HAVE | 0403_plc_resume, CampusTwin 0484_student_portfolio |

### Procurement and assets (Eternity Operations + Finance)
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Requests | HAVE | 0850_store_purchase (pur_request, CampusTwin "my requests") |
| Price-range approvals | HAVE | Amount slabs, edition-aware chain (0850, 0655) |
| Quotes | HAVE | pur_quote with L1 (0850) |
| PO | HAVE | 0850, apps/ops print/po |
| GRN | HAVE | Goods receipt into inventory (0850) |
| Assets auto-created | PARTIAL | Ops asset -> Finance asset draft (0584_link_fin_assets); a GRN does not create an Ops asset |
| Asset allotment | HAVE | asset.assigned_staff_id (0320_ops_facilities) |

### Venue booking (Eternity Operations)
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Buildings -> rooms | PARTIAL | facility with building/floor as text (0320) |
| Calendar, clash detection | HAVE | Exclusion constraint on approved bookings (0320 facility_booking_no_overlap) |
| Waitlist | MISSING | not found |
| Timetable / exam holds | MISSING | Timetable rooms are free text; exam_room link only (0320 note) |
| Recurring | HAVE | Weekly (0320) and monthly (0424_opsg_gaps) |
| Add IT / housekeeping needs | MISSING | Booking has purpose and attendees only |

### Mess (Eternity Operations) — detail in (8) below
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Menus | HAVE | 0316 mess_menu, week copy |
| QR / OTP meal coupons | HAVE (QR, 10 Dec) | 0908: per-meal or per-day coupons with a random token, day + meal window, single use, cancel/reissue, guest coupons, share link, closures; counter takes ID card, coupon or either. No OTP |
| Meal counts | HAVE | 0316 mess_counts |
| Vendor billing from counts | HAVE (10 Dec) | 0908 ops.mess_caterer + ops_mess_vendor_statement (served heads x per-head rate, print/CSV); no Finance bill made from it |

### Committee management
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Committees / sub-committees | PARTIAL | Desk committees (SGRC, ICC, anti-ragging, SC/ST, generic) with members and term (0353_desk_statutory_workflows); no sub-committees |
| Tenure | HAVE | term_from / term_to (0353) |
| Meetings, agendas, minutes | PARTIAL | Only Alumni association committees have meetings + minutes (0379); none for institution committees; no agendas |
| Action owners | PARTIAL | Desk tasks (0849_desk_tasks) not tied to meetings |

### Communication
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Targeted e-notices | HAVE | Announcements by class/section (0032, 0170) |
| Social feed | HAVE (college/university) | TALK forum (0243, 0810-0819) |
| Polls | PARTIAL | Forms and surveys to groups (0210_forms); no one-tap poll |
| Events with registration / payment / attendance | PARTIAL | Alumni events with tickets, payment, check-in (0366); CampusTwin only has form sign-ups |
| SMS, email, in-app, WhatsApp | HAVE | 0091_notifications (own SMS/WhatsApp HTTP gateway, Amazon SES, inbox) |
| Exotel IVR | MISSING | no voice/IVR found |

### Help centre / workflows
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Custom request forms | HAVE | Desk forms (apps/desk settings/forms), CampusTwin forms 0210 |
| Multi-department approvals | HAVE | Desk workflows with steps (0353), e-office file movement (0848) |
| Anti-ragging / women's / harassment grievances | HAVE | 0353, 0903_student_grievances |
| Certificates | HAVE | 0085, 0623_certificate_kinds |
| ID reissue | MISSING | ID cards with leaver reason (0831); no reissue request flow found |
| Equipment booking | MISSING | Facility booking covers rooms only |

### Parent app
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| Multiple wards | HAVE | Parent codes (0511_ct_parent_codes, src/app/parent-join) |
| Attendance, results, fee payment | HAVE | CampusTwin parent screens (web) |
| Gate-pass approval | PARTIAL | Schools only (0650) |
| Skip-class alerts | PARTIAL | Daily absence alert (0094 'absence'); lecture/period absence alert not found |
| Native mobile app | MISSING | Web only |

### Intelligence and AI
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| 100+ dashboards | PARTIAL | Overview summaries (0600-0602), higher-ed dashboards (0251), product reports; not 100+ |
| Self-serve analytics | MISSING | not found |
| Natural-language questions | MISSING | Twin page is UI only, Send disabled (src/app/dashboard/twin/page.tsx) |
| AI assessment generation | MISSING | not found |

### Integrations — detail in (6) below
| Feature | Ours | Evidence / what's missing |
|---|---|---|
| 13 gateways | PARTIAL | 6 + test (0864) |
| Tally / Zoho / Oracle | PARTIAL | Tally only |
| Turnitin | MISSING | |
| Koha | MISSING | Own library + OPAC instead (0318, 0847) |
| Exotel | MISSING | |
| Google / Microsoft SSO | HAVE | OAuth sign-in (0239_sign_in_methods); SAML page is a disabled placeholder (src/app/dashboard/settings/developer/sso) |
| Biometric / RFID / face devices | PARTIAL | HR staff only; see (6) |

### Missing, ranked by value (owner to decide)
1. Native mobile app (their moat; we are web only).
2. Student-side device attendance: no machine link for student class, hostel or gate attendance (HR has it for staff).
3. Mess vendor billing from counts, and per-meal QR/OTP coupons.
4. Committee meetings for institution committees (agenda, minutes, action items tied to Desk tasks).
5. PhD / research scholar management (supervisor, RAC, thesis, examiners, viva).
6. Venue: waitlist, timetable/exam holds, service needs (IT/housekeeping), equipment booking.
7. Admissions: quota/category seats and merit, applicant bulk import, admission fee at offer.
8. Turnitin (plagiarism) and class video links (Meet/Teams/Zoom) in LMS.
9. Selfie + geofence staff attendance in HR.
10. Accounting export for Zoho Books / Oracle; % late fee; gateway per programme + convenience charge; loan partner hand-off.
11. College gate-pass parent approval; lecture-level absence alerts; IVR (Exotel).
12. Hostel room choice by preference; ID card reissue request.
13. Trimester terms, audit/zero-credit course flag, elective basket rules, topic outcomes, single grade book.
14. AI: natural-language questions, self-serve analytics, assessment generation (AI last per roadmap).

### (6) Device links — what exists, exactly
**Staff attendance machines (Eternity HR) — HAVE, the deepest part.**
- Machines push straight to HR, no file needed (0308_hr_punch_devices: hr.punch_device, hr.punch_raw deduped by machine + user
  code + time, hr.device_ingest). Vendors in the table: zkteco, cosec, hikvision, biostar, realtime, mantra, other.
- Protocols (apps/hr/src/lib/punch-push.ts):
  - ZKTeco "ADMS" / PUSH SDK (also eSSL, Identix and other ADMS firmware): /iclock/cdata, /iclock/getrequest, /iclock/devicecmd
    (apps/hr/src/app/iclock/*), or /api/punch/<secret>/iclock/... for firmware that takes a path.
  - Hikvision ISAPI event notification (AccessControllerEvent JSON / multipart) — Hikvision face terminals therefore work as
    push devices; we do no face matching ourselves.
  - Suprema BioStar 2: no push; its events/search JSON accepted if a relay posts it.
  - Matrix COSEC, Realtime, Mantra, generic: best-effort JSON or form posts to /api/punch/<secret>/<vendor> (no public spec found).
- Scale path: polls from known machines answered in the Worker; uploads go to the queue eternity-punches and the jobs Worker
  stores them via punch_ingest_many (0839_punch_queue; apps/hr/src/lib/punch-ingest.ts; apps/jobs/src/consumers.ts "punches").
- Safety: per-machine secret (hash only), allowed IP list and new-IP flag (0387), per-address limits, unknown-code list to map.
- Other inputs: CSV / text / Excel punch-file import (apps/hr/src/lib/punch-file.ts, attendance/import); open API
  POST /attendance/punches up to 500 (apps/hr/src/lib/api-spec.ts, 0312, source 'api'); rotating gate QR codes staff scan with
  their phone (attendance/qr, /scan); Operations gate scans of staff become HR punches (0594_link_gate_attendance).
- Missing in HR: selfie check-in, geofence, our own face recognition; pull-mode SDKs (ZK TCP 4370 pull, BioStar polling)
  are not built — a relay is needed for those.

**Students (CampusTwin / Operations) — PARTIAL, scan-based only.**
- Gate: ops_gate_scan (0319) takes a student ID-card QR (verify token), admission no or university reg no, typed or camera
  scan; for schools it also marks the day present (0110 scan_student_card logic); colleges/universities are only logged.
  Leaving without an approved pass is flagged.
- Hostel: night roll by hand (ops_hostel_mark_roll) and in/out log (hostel_checkin_log) by ID-card scan; no machine.
- Class attendance: entered by teachers (lecture attendance 0123); no machine or RFID input.
- Not found: any biometric/RFID/face machine feed for students (no student equivalent of hr.punch_device).

**Library — PARTIAL.** Copies carry barcode and RFID tag (0318 library_copy.rfid_tag); tags come in as a file from the tag
encoder (library_rfid_import); the issue desk, door register and stock check accept a scanned tag or barcode as typed input
("no reader hardware link yet", apps/ops/src/app/(app)/library/rfid/page.tsx). No SIP2 / RFID gate / self-check kiosk link.
Koha: MISSING (we run our own catalogue + public OPAC, 0847; no MARC import found).

**Transport GPS — HAVE.** Optional bus trackers post to apps/ops /api/gps with a secret (Traccar Client format); the
conductor's phone is the default (0317, ops transport/devices).

**Turnitin — MISSING.** No plagiarism service anywhere (LMS, thesis).

**Exotel / IVR — MISSING.** Messaging is SMS / WhatsApp via the institution's own HTTP gateway and email via Amazon SES
(0091); no voice calls or IVR approvals.

**Google / Microsoft SSO — HAVE (OAuth), SAML MISSING.** Sign-in buttons Google and Microsoft per institution (0239);
files are kept only in our own storage (Drive/OneDrive storage removed 13 Dec 2026, 0998-0999). SAML (Entra, Okta, Shibboleth) is a hidden, disabled placeholder pending a paid
Supabase plan (src/app/dashboard/settings/developer/sso/page.tsx).

**Video conferencing — PARTIAL.** Google Meet / Microsoft Teams links created through the organisation's connected account for
HR interviews (0311, apps/hr meeting-server.ts) and alumni online events (0366, Meet/Teams or a pasted Zoom link). No video
link for classes/lectures in CampusTwin; no Zoom API.

**ID card QR / barcode.** Student ID cards carry a QR verify token (0089_id_cards, 0107 family cards); the same resolver
(app.opsb_resolve_student, 0315) is used at the gate, hostel, mess and library.

### (8) Operations mess — what exists, exactly (0316_ops_mess, 0316b, 0420; apps/ops/src/app/(app)/mess/*)
- Messes are Operations units; settings per mess: linked hostel, capacity, billing per_meal or flat monthly, rates per
  breakfast / lunch / snacks / dinner, guest rate, rebate minimum days, skip cut-off hours, fee due days.
- Menus: per day and meal, items, veg flag, note; copy a week; anyone at the campus reads it (CampusTwin hostel page).
- Meal plans: students enrolled one by one or a whole hostel; meals chosen per plan (bitmask of the 4 meals); change/end plan.
- Opt-out: student or family skips a planned meal before the cut-off (mess_skip_meal, src/app/dashboard/hostel). Students away
  on an approved hostel pass are taken off automatically. There is no opt-IN booking of a single meal for non-members; a meal
  served without a plan is charged as a casual meal.
- Counter: scan the ID-card QR (camera or scanner) or type admission / university number (ops_mess_scan, mess/meals page);
  shows diet and foods to avoid and sick-meal flag; refuses a second serving of the same meal ("Already served"); or tick a list.
- Guests: named guests per meal, paid cash or billed to a student.
- Sick meals: request by student/family, accept / decline / done by the mess (no health details).
- Counts: mess_counts per day by meal and diet: planned, away, skipped, expected, served, sick, plus guests (mess/counts page).
- Stock: items issued to the mess from linked stores into inventory (0420 store links; mess/stock page).
- Student bills: month close makes drafts (per meal: planned meals not skipped and not away + casual + guests; flat: monthly
  rate less pass rebate days), then posted into CampusTwin fee invoices ("Mess (name, Mon YYYY)"), 400 per call, cancel while
  unpaid (0316b). Families see bills in Fees; Finance sync carries them.
- MISSING vs Digii "QR/OTP coupons + meal counts for vendor billing":
  1. Per-meal coupons: no coupon/token per booked meal, no one-time code (OTP) for a student without a card, no prepaid meal
     wallet. Our "coupon" is the student's permanent ID-card QR.
  2. Vendor (caterer/contractor) billing: no caterer record on a mess, no per-head contract rate, no monthly bill to the
     vendor built from served/expected counts, and no link from mess counts to Operations vendors or Finance purchase bills.
  3. Meal booking (opt-in) for non-plan students and day scholars, and a booking cut-off headcount sent to the vendor.
