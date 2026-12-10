# EduVerse (demo.eduvverse.com) — competitor study, 10 Dec 2026

Source: their public demo only (sample institution "Northfield Institute of Technology"), entered through the four one-click
demo roles on /login. Nothing was submitted, no lead form filled, no assistant consent given. Read with the page text, the
search palette (lists every page per role) and the demo's own page bundle (menu and route names).

## How much of the demo is real (read this first)
- About 225 menu pages across 12 admin modules + Employee/Student/Applicant portals. Only these are working screens:
  - 12 module dashboards (4 stat cards + one chart each), the Employee, Student and Applicant dashboards;
  - 13 report tables (Attendance Report, Employee Salary, Applicant Creation, Student ID Card Report, Employee list,
    Room list, Hostel Application Report, Indiscipline incidents, Support Ticket Report, Transport Allocation Report,
    Daily Collection, Leave Balance) — all on the same table component;
  - On-screen evaluation (Allotted Copies -> Start Assessment) and a desktop answer-sheet scanner (/desktop, tour only).
- Every other page shows its title, one-line description and tab names, then "This screen is part of the full EduVerse
  product. Book a demo". So for ~190 pages we know WHAT exists (names, tabs, description) but not the fields or workflow.
  Rows below marked (stub) are from names only. A few routes are "Page not found" (hostel session/settings/role-assign
  base routes, some employee "base" routes).
- Lead gate: after 180 seconds of free exploring a modal blocks the screen ("Enjoying the tour? Tell us who you are":
  name, work email, institution, role [Principal/Director, Registrar/Admin, IT, Faculty, Other], phone optional,
  DPDP consent). It was not filled; each role was opened in a fresh tab instead.

## (1) Overview
- Who: higher education only — tagline "The intelligent backbone for your entire university"; "Admissions, academics,
  exams, fees, HR and campus life — one login". Sample data: B.Tech CSE/IT/ECE/ME, BCA, MBA; NAAC-style OBE; Indian
  reservation categories (OBC, SC, ST, EWS); DPDP Act consent. No school edition visible.
- Structure: ONE web app with a module switcher (top-left grid popover), not separate products. Admin sees 12 modules:
  Academic, Account (payroll), Admission, Assessment, Hostel, HR, Infra, Library, Proctor, Student Account (fees),
  Support, Transport (+ Employee self-service). Tour copy says "15 modules". Each role sees only its modules.
- Roles in demo: Administrator (Dr. Meera Iyer, "Dean · HoD approver"), Faculty (Prof. Arjun Khanna, Associate Professor
  CSE; modules Employee, Assessment, Academic, Proctor), Student (Riya Sharma, B.Tech CSE Y3; module Student only),
  Applicant (Kabir Menon, B.Tech 2026; module Applicant). Role menu (bottom-left): Signed in as X, switch to the other
  three, Restart tour, Reset demo, Log out.
- Sign-in options shown: Google, Passkey, WhatsApp, Email OTP, Username & Password.
- Extras: desktop scanner app for answer books (watch folder + bubble reading), voice/text assistant widget ("Talk",
  ElevenLabs + Google, consent required, recorded 90 days), "Ask AI" plain-English filters on every report.
- Shell/UX: dark theme by default + light toggle; black sidebar with grouped menu; tabs across the top of each page
  group; bell with notifications; ⌘K "Search pages" palette over every page of every module (grouped by module, shows
  parent group); greeting "Good morning, Meera!" + quote + date; "Demo · sample data" badge; guided tour with chapters.

## (2) Per role -> module -> page

### Shell (all roles)
- Module switcher: icon grid popover "Modules".
- Search pages ⌘K: command palette of all pages; each item shows page name + group (e.g. "Discipline — Programme Creation").
- Notifications (bell, red count 5): e.g. "Scanning complete — 36 answer copies uploaded from Exam Cell desktop" (2m),
  "Copies allotted — 12 CS301 copies are waiting for your evaluation" (18m), "Leave request — Prof. Arjun Khanna applied
  for 2 days casual leave" (1h), "Timetable published — B.Tech CSE Year 3 timetable for Week 14 is live" (3h),
  "New applications — 24 applications received for B.Tech 2026 today" (5h). Relative times, title + one line.
- Theme toggle (sun/moon, "Dark mode" tooltip). Light theme is a plain white version of the same layout.
- Tour bar (bottom centre): Resume tour / Chapters — The basics (login, modules, AI query, saved views/pivot/export);
  Answer-sheet scanning; On-screen evaluation; The student portal.
- Talk widget (bottom-right): Talk (voice call), chat bubble, collapse. Opening it shows "Before we start" consent
  (conversation recorded as text, kept 90 days, processed by ElevenLabs and Google) with Not now / Agree and start.

### Standard report table (every real report)
- Toolbar: search box; Columns (checkbox list per column); Export; on the attendance report also Saved views and Pivot.
- "Ask AI" bar: "Ask in plain English, e.g. ..." + 3 example chips. Clicking "CSE 3rd year, attendance below 75%" turned
  into filter chips "Programme is B.Tech CSE x", "Year is 3 x", "Attendance < 75% x", "Clear all", toast "AI updated your
  filters". Other examples: "Hostellers with fees pending", "ECE girls with CGPA above 8.5".
- Saved views: "Detention risk (< 65%)", "Final year". Pivot: right-side drawer "Pivot · average attendance by programme"
  bar chart "Based on 5 filtered rows" with hover values. Tour text: exports can be scheduled to land in inboxes weekly.
- Coloured values (attendance under 75% red), status pills (Pending / Partially Paid / Paid), paging "300 records,
  10 / page".

### Administrator

Academic (dashboard: Students active this term 4,820; Courses offered Term 2026-27 odd 312; Avg attendance this week 84%;
Below 75% need attention 286; chart Attendance by programme %)
- Session (stub): create/manage academic sessions.
- Counselling Form (stub): mentors submit counselling forms for mentees.
- Programme Creation (stub), tabs Programme / Discipline / Domain / Specialization.
- Batch Configuration (stub), tabs Batch Creation / Batch Scheme / Term Course Offer / Batch Term Reports.
- Course Setting (stub), tabs Course Level / Course Component.
- Collaboration (stub), tab Course Collaboration.
- OBE (stub), tabs Bloom's Skill Set / Bloom's Cognitive Process Level / Knowledge Category / Programme OBE / Course OBE /
  Attainment Level.
- BOS (stub): Create BOS (Board of Studies).
- Course (stub): Create Course / Course Offer.
- Group (stub): Create Group / Group Allotment Report / Group Change / Group Coordinator.
- Lesson Plan (stub): Propose Lesson Plan / Lesson Plan Report (propose -> approve flow implied).
- Roster (stub): Day-Based Holiday / Weekly Holiday / Time Slot / Time Table Policy / Time Table / Generate Time Table /
  Event / Roster Policy / Teaching Load.
- Term Registration (stub): Registration Window / Student Term Registration / Registration Approval / Registration
  Reports / Term Wise Registration Report.
- Attendance: Attendance Configuration / Attendance Eligibility Configuration / Attendance Lock / Attendance Report (REAL)
  / Detainee Report / Attendance Capping Policy / Attendance Request Report.
  - Attendance Report (REAL): columns Roll No, Student, Programme, Year, Section, Gender, Attendance %, CGPA, Hosteller,
    Fee status; 300 rows; Ask AI, Saved views, Columns, Pivot, Export.
- Mark Attendance (stub): Date Wise / Attendance Report ("sessions you coordinate").

Account = payroll (dashboard: Employees on payroll Sep 2026 642; Net payout Rs 412 lakh; TDS deducted Rs 38 lakh;
Pending declarations due 15 Oct 57; chart Monthly payout)
- Salary Structure (stub): Pay Group / Component / Component Configuration / Salary Configuration / Update Salary Structure.
- Taxation (stub): TDS / Income Tax / Income Tax Configuration / Income Tax Declaration.
- Welfare (stub): Welfare Configuration.
- Bank (stub): Add Bank / Add Account / Add Organization Account.
- Flexible Benefits (stub): Create Component / Component / Release Flexible Benefit.
- Pay Cycle (stub): Creation. Pay Run (stub): Lock Days / Process Salary / Payslip. Session (stub).
- Reports: Employee Salary (REAL: Code, Employee, Department, Designation, Gross; 40 rows; Columns, Export) /
  Employee Declaration (stub).

Admission (dashboard: Applications cycle 2026 9,214; Verified (documents checked) 6,120; Seats offered round 2 1,480;
Enrolled (fee paid) 1,122; chart Daily applications last 6 days)
- Admission Sessions (stub). Reservation (stub): Vertical Reservation Categories / Horizontal Reservation Categories /
  Reservation Policy Creation. Programme Eligibility (stub): eligibility policy per programme.
- Admission Cycles (stub): Admission Cycle / Intake Configuration (rounds; "Seats offered Round 2").
- Scholarship/Relaxation (stub): Scholarship Application / Approval.
- Batch Change (stub): Batch Change Policy Creation / Student Batch Change.
- Applicant: Applicant Creation (REAL: Application No, Applicant, Programme, Category [OBC/SC/ST/EWS], Score, Status;
  statuses Applied -> Verified -> Seat Offered -> Enrolled; 60 rows; Columns, Export).
- Provisional Admission (stub). Reports (stub): Admission Overview / Reservation Breakdown Report.
- CRM Integration (stub): CRM Integration Logs. Fee Payment (stub): Student / Applicant Fee Payment.
- Cancellation & Refund (stub): Cancellation Requests / Refund Policy.

Assessment (dashboard: Exams scheduled Nov 2026 end-term 186; Copies scanned 14,210; Evaluated 9,870; Pending
moderation (awaiting HoD) 412; chart Evaluation progress by programme)
- Assessment Configuration (stub): Method / Item / Policy / Course Assessment Policy. Grading (stub): Policy.
- Exam (stub): Exam Shift / Exam Conduct Window / Exam Schedule / Exam Room Infrastructure / Exam Seating Plan / Exam
  Schedule Approval / Exam Attendance. Exam Reports (stub, printable): Seating Plan Report / Attendance Report.
- Digital Evaluation: Answer Sheet Format Policy / Answer Sheet Scanning Window / Answer Sheet Scanning (REAL: "Answer
  sheets are scanned in the desktop app ... watches a folder on the exam-cell computer, reads roll numbers and paper IDs
  from the bubbles, uploads clean copies straight to evaluation", button Open the desktop scanner) / Scanned Copy Report /
  Mapping Report / Evaluation Scheme / Course Evaluator / Allotted Copies (REAL, see Faculty).
- Question Paper (stub): Request / Create / Approval / Report / Schedule Mapping.
- Evaluation (stub): Marks Entry ("marks entry, moderation and result publishing").
- Desktop scanner (/desktop, from bundle text): pick exam session + question paper (template); set watch folder and
  output folder (filed into queue / pending / rejected / completed); readiness checklist (template loaded, folder
  reachable, connection); Start scanning; reads corner marks (fiducials) and bubble grids; per-copy states Waiting to be
  read -> Finding marks & bubbles -> Read OK -> Sending -> Saved in EduVerse, or Needs review / Upload failed / Not a valid
  answer sheet ("Template not matched", "Fewer pages than this paper should have", duplicate roll); "Pause when a copy
  needs review"; fix panel highlights the bad bubble column, pick the digit, Accept & next / Re-read / Reject sheet;
  offline scanning with uploads queued and auto-retry; live feed, scan history, today's copies, CSV export; PIN lock after
  10 minutes idle; Template designer (calibrate corner marks and bubble grids per answer-book format).

Hostel (dashboard: Total capacity 2,400 beds; Allocated 2,112; Pending applications 96; Withdrawals 34; chart Occupancy
by hostel %)
- Hostel Session / Hostel Settings (buildings, floors, rooms) / Hostel Role Assignment (all stub).
- Hostel Application: Apply Window Unlocking (stub) / Application Report (REAL: Roll No, Student, Programme, Gender, Year;
  121 rows) / Hostel Allocation (stub) / Hostel Allocation Report (stub).
- Hostel Withdrawal List (stub). Hostel Machine Record: Machine Record Report (access-control machine records) (stub).

HR (dashboard: Employees active 642; On leave today 23; Onboarding in progress 8; Separations this quarter 5; chart
Headcount by department)
- Onboarding: Employees (REAL: Code, Employee, Gender, Department, Designation, Joined, Email; 40 rows) / From Aadhar
  (stub). Description: "direct entry, Aadhaar verification, user conversion, and recruitment integration".
- Shift (stub): Shift / Shift Policy (incl. rotation schedules).
- Leave (stub): Leave Creation / OD Leave Configuration / Leave Clubbing / Leave Quota / Leave Advance Credit / Leave
  Balance / Apply Leave (on behalf).
- Holiday (stub): Day Based Holiday / Weekly Off. Penalization (stub): Penalization Policy (discipline and conduct).
- Attendance (stub): Calendar / Punches / Regularize / Compensatory. Reports (stub): Attendance Summary.
- Separation (stub): resignation, clearance, final settlement.

Infra (dashboard: Buildings 14; Rooms configured 486; Labs with equipment 62; Cameras online 210; chart Room utilisation %)
- Configuration: Campus / Building / Room (REAL: Room, Building, Type [Classroom/Lab/Seminar Hall], Floor, Capacity;
  40 rows) / Camera (stub). Allocation (stub): rooms to students, staff or departments.

Library (dashboard: ID cards issued students 4,610; Staff cards 640; Hostel cards 2,090; Workspace bookings this week
318; chart Workspace bookings) — note: no books/circulation at all; "Library" here = ID cards + workspace booking.
- Library Reports: Student ID Card Report (REAL: Roll No, Student, Programme, Email, Phone; 300 rows) / Employee ID Card
  Report / Hostel Student ID Card Report (stub). Workspace: Workspace Report (stub).

Proctor = discipline + mentoring (dashboard: Incidents reported this term 48; Under review (committee) 11; Mentees
assigned 4,820; Counselling sessions this month 1,240; chart Incidents by type)
- Indiscipline: Corrective Action / Severity Configuration / Indiscipline Policy (stub) / Reports = preliminary incidents
  (REAL: ID, Student, Roll No, Type [Late entry, Property damage, Dress code, Ragging complaint, Mobile in exam hall],
  Severity [Minor/Major], Status [Reported / Under Review / Closed], Date; 15 rows).
- Counselling Policy (stub; approval authority groups). Mentor Report (stub; mentor groups and counselling records).

Student Account = fees (dashboard: Collected today Rs 18 lakh; Fee due 1,240 students; Partially paid 410; Fully paid
3,170; chart Daily collection)
- Fee Category / Fee Component / Discount Coupon / Split Payment / Pre Admission (Application Fee, Lead Fee) / Fee Payment
  (Student, Applicant) / Academic Fee (Configuration, Demand) / Hostel Fee (Configuration, Demand) / Transport Fee
  (Configuration, Demand) / Scholarship/Relaxation Configuration (all stub).
- Reports: Daily Collection (REAL: Date, Transactions, Amount; 30 days) / Tally Report / Bank Account Report (stub).
- Refund (stub): Pending Refunds / Refund List / Cancellation Refunds.

Support (dashboard: Open tickets 37; In progress 22; Resolved this month 318; Avg resolution 9 hours; chart Tickets by
category)
- Category Configuration (stub): categories, authority groups, priorities, escalations.
- Support Ticket Report (REAL: Ticket, Subject, Category [Library, IT, Hostel, Accounts, Maintenance], Raised by,
  Priority [Low/Medium/High], Status [Open / In Progress / Resolved], Created; 25 rows).

Transport (dashboard: Routes active 28; Vehicles in service 41; Students allocated 1,860; Pending requests 74; chart
Seats filled by route %)
- Vehicle (stub): Vehicle / Seat Matrix. Vendor (stub): vendors and contacts. Route (stub): routes, stops, vehicles.
- Student: Apply Window / Application Report / Allocation (stub) / Allocation Report (REAL: Roll No, Student, Programme,
  Route "Route 1 · Sector 62"; 84 rows).

### Faculty (Prof. Arjun Khanna) — modules Employee, Assessment, Academic, Proctor
- Employee dashboard: Leave balance (casual + earned) 14; Present this month 19 days; Pending approvals 3; Copies to
  evaluate (CS301) 12; chart Weekly check-in hours Mon-Sat.
- Employee menu (all stub except Leave Balance): Attendance Request Approval (students' requests); Calendar (Attendance
  Calendar, Punches); Leave (Apply Leave on behalf — admin); Preliminary Incident (report a student incident); Regularize
  (Request, Approval); Apply Regularize (admin); Incident Review (review incident reports assigned to you); Leave (Apply
  Leave, Leave Approval, Substitute Leave Approval, Leave Balance [REAL: Code, Employee, Department, Balance days]);
  Compensatory (Request, Approval); Attendance Calendar (admin); Payroll (Declaration, Payslip); Mediclaim (apply, view,
  balance); Form 16 (16A, 16B); Mediclaim (admin view); Counselling Review (approve mentor counselling forms); Reports
  (Attendance Summary); Grievance (Apply, Review Employee, Review Student); Suggestion (Apply, Review Employee, Review
  Student); Maintenance (Apply, Review Employee, Review Student).
- Assessment / Academic / Proctor: same menus as the administrator (the demo does not trim them).
- On-screen evaluation (REAL, Allotted Copies -> Start Assessment): table Script Code, Paper Code, Course Code, Course,
  Batch, Set, Round No., Round (First evaluation), Round Status, Allotted At, Closes At, Anonymous (Yes), Submitted At,
  Marks, Evaluation Status (Frozen / Unfrozen); assessment window banner "End Semester Examination · Nov 2026 · Round 1 ·
  10 Nov -> 20 Nov". Marking screen: answer sheet ID + "Anonymized" badge; prev/next sheet (2 / 6); timer; total 0 / 50;
  Save now / Submit answer sheet; page thumbnails with "annotated" count; cover page identity masked; toolbar Tick, Cross,
  Half tick, Query, Place marks, Comment, Pencil, Highlight, Seen stamp, Eraser, Undo, zoom, fit width, page x / 4;
  right panel tabs: Marking scheme (sections A/B with rules "answer any one", per-question marks box, Not attempted,
  Go to page), Model answer (answer text + expected points with marks + examiner note), Remarks & flags (overall remarks
  visible to student after result; flags Needs second evaluation [marks averaged per policy], Refer to moderator,
  Illegible handwriting, Suspected unfair means [opens an incident with the exam cell]; activity log); section totals;
  Review & submit; status bar (pages annotated, questions marked, autosave); keyboard shortcuts (T tick, X cross, H half,
  Q query, M marks, C comment, P pencil, L highlight, S seen, E eraser, Ctrl+Z, PgUp/PgDn, J/K next/prev question,
  Ctrl+Enter submit). After submit marks lock and go to the moderator (tour).

### Student (Riya Sharma)
- Dashboard (REAL): Today timeline — 5 sessions with time, course, room, teacher, code, status pill (Present / Ongoing /
  Upcoming), progress bar on the running class, lunch break, lab batch "Batch A2"; Attendance ring 82.4% (154 of 187
  sessions) with warning "1 course below 75% — CS505 72.5%"; profile card (email, phone, DOB, programme, department, join
  year, Pay Fees button); calendar (month/year).
- Menu (all stub): Time Table (Daily, Weekly); Attendance Request; Preliminary Incident (report); Fee Payment (Demand);
  Registration (Term Registration); Examination (Date Sheet, Hall Ticket, Result); Grievance; Courses (enrolled courses
  and course-wise attendance); Suggestion; Hostel (Application, Status); Maintenance; Transport (Application, Status).

### Applicant (Kabir Menon)
- Dashboard (REAL): Application NIT-ADM-26-4001; Documents verified 6; Seat offers round 2: 1; Fee due Rs 85,000;
  donut "Application progress" Done / Pending. Menu: Fee Payment (Demand, stub). Role card says "Apply, verify documents,
  accept a seat and pay online".

## (3) Notable / distinctive features and UX ideas
1. Answer-sheet scanning + on-screen evaluation — their headline: desktop scanner reads OMR bubbles on answer books, holds
   misreads for a human, uploads to anonymised marking with annotation tools, model answer, second-evaluation averaging,
   moderator, and unfair-means flag that opens a discipline incident. Strongest differentiator vs us.
2. "Ask AI" on every report: plain English -> visible, removable filter chips (not a black-box answer). Plus saved views,
   pivot drawer and (claimed) scheduled email exports. One table component used everywhere.
3. ⌘K page search across all modules; module switcher grid; consistent "group page with tabs" pattern.
4. Notifications written as a sentence with a count ("12 CS301 copies are waiting for your evaluation").
5. Student "today" timeline with the running class, room and teacher, and red early-warning for courses under 75%.
6. Reservation done properly for Indian higher ed: vertical + horizontal categories and a reservation policy,
   programme eligibility policy, admission cycles with intake and rounds, reservation breakdown report.
7. Proctor module: preliminary incident (staff or student can report) -> review -> committee -> corrective action, with
   severity configuration and policy; mentoring counselling forms with approval.
8. Employee self-service bundles HR + payroll + support: mediclaim, Form 16, declarations, grievance/suggestion/maintenance
   for both staff and students, each with "review" queues.
9. Lead fee and application fee (pre-admission), discount coupons, split payments.
10. Voice assistant on the site (ElevenLabs) — sales tool, not product.

## (4) Feature check against our suite (read-only, 10 Dec 2026)
CampusTwin = src/ + supabase/migrations; Eternity apps in apps/*. Evidence = migration numbers or paths. Reuses
eternity-plans/digii-study.md where it checked the same thing. "MISSING" = a search found nothing, not proof of absence.
EduVerse items marked (stub) are known only by name.

### Platform / UX
| EduVerse feature | Ours | Evidence / what's missing |
|---|---|---|
| One login, module switcher | HAVE (different) | CampusTwin + separate Eternity products by design |
| Google / passkey / WhatsApp / email OTP sign-in | PARTIAL | Google/Microsoft OAuth (0239); passkey and WhatsApp OTP not found |
| ⌘K search across pages | PARTIAL | src/app/dashboard/search exists (records search); a page palette across all modules not checked |
| Plain-English AI filters on reports | MISSING | Twin page is UI only (digii study); AI last per roadmap |
| Saved views / column chooser | PARTIAL | HR saved list views (0275); not a shared table feature across CampusTwin |
| Pivot chart from a filtered table | MISSING | not found |
| Scheduled email exports | MISSING | not found |
| Dark + light themes | HAVE | owner rule: dark and light designed separately |
| Voice/chat assistant | MISSING | (sales widget; not a product gap) |

### Academic
| EduVerse feature | Ours | Evidence / what's missing |
|---|---|---|
| Programme / discipline / domain / specialization | PARTIAL | Programmes, departments, courses (0119); specialization/minor/honours tracks not found |
| Batch, batch scheme, term course offer | HAVE | 0119 higher-ed structure, course offering per semester; lateral entry 0940 |
| Course level, course component (L-T-P parts) | HAVE | Subject parts theory/practical/tutorial (0200), credits (0119) |
| Course collaboration (shared/co-taught courses) | PARTIAL | Electives across sections (0160), backlog classes (0220); cross-department co-ownership not found |
| OBE: Bloom levels, programme/course OBE, attainment levels | HAVE | 0270, 0490, 0491 |
| OBE: Bloom skill set, knowledge category (factual/conceptual/...) | MISSING | not found |
| Board of Studies (BOS) | MISSING | not found (digii study also) |
| Groups: create, allotment, group change, coordinator | PARTIAL | Lab batches within a section (0200); group change request and group coordinator not found |
| Lesson plan propose -> approve, report | PARTIAL | Lesson log of what was taught (0199); forward plan with approval not found |
| Holidays, weekly off, time slots | HAVE | calendar/holidays, timetable periods (0034) |
| Timetable + generate timetable + policy | PARTIAL | Generator for schools (0178, src/lib/timetable-solver.ts); college generator with policy not confirmed |
| Events | HAVE | calendar events |
| Teaching load | HAVE | Faculty workload (0160, 0223) |
| Term registration window, student registration, approval, reports | HAVE | 0121 course registration, 0122 seats, CBCS waitlist |
| Attendance configuration, eligibility, lock, detainee report | HAVE | 0131 lock/holds, 0205 rules per subject, 0632 debar, condonation |
| Attendance capping policy (limit on OD/leave credit) | MISSING | not found |
| Student attendance requests + report | HAVE | 0200 corrections + medical leave, 0224 |
| Mark attendance date-wise | HAVE | 0123 lecture attendance |
| Mentor counselling form + approval + policy + report | PARTIAL | student_mentor + counselling notes (0251); approval chain/policy not found |

### Admission (Applicant portal included)
| EduVerse feature | Ours | Evidence / what's missing |
|---|---|---|
| Admission session / cycle / rounds / intake | PARTIAL | Admission year (0621), seats per class (0112), offers + waiting list (0177); rounds and intake matrix per programme/category not found |
| Vertical + horizontal reservation, policy, breakdown report | MISSING | category only as UDISE student field (0176); no reserved seats |
| Programme eligibility policy | MISSING | merit/score (0112) but no eligibility rules per programme |
| Applicant list with category, score, status | PARTIAL | enquiry pipeline + merit (0112, 0116); category column not on applicants |
| Scholarship/relaxation application + approval | HAVE | 0846 scholarships (Finance + CampusTwin) |
| Batch change policy + student batch change | MISSING | no section/batch change request found |
| Provisional admission | HAVE | 0624 |
| CRM integration logs | HAVE | Meritto connector (0345) |
| Applicant / student fee payment | HAVE | application fee online (0177, 0864) |
| Cancellation requests + refund policy | HAVE | 0621 cancel frees seat, 0649 UGC refund slabs |
| Applicant dashboard (docs verified, seat offer, fee due, progress) | PARTIAL | apply page + offer messages; an applicant login dashboard not confirmed |

### Assessment
| EduVerse feature | Ours | Evidence / what's missing |
|---|---|---|
| Assessment method/item/policy, course assessment policy | HAVE | CIA components, sign-off (0166), exam rules (0142) |
| Grading policy | HAVE | 0126 |
| Exam shift, conduct window, schedule, approval | HAVE | exam sessions/timetable (0106), slots; schedule approval step not confirmed |
| Exam room infrastructure, seating plan, reports | HAVE | 0165 seating, 0180 rows/benches, 0229 |
| Exam attendance | HAVE | 0180 late arrivals, booklets |
| Question paper request / create / approval / schedule mapping | HAVE | 0193 setter -> moderator, timed release |
| Anonymous coded scripts, evaluator allotment, central valuation | HAVE | 0166, 0193 |
| Answer-sheet scanning desktop app (OMR bubbles, misread review, offline) | MISSING | not found |
| On-screen marking with annotations, model answer, marking scheme | MISSING | marks entered by code, no scanned copy viewer |
| Second evaluation averaging, moderator referral, unfair-means flag -> incident | PARTIAL | revaluation (0158), moderator for papers (0193); per-copy flags and auto second valuation not found |
| Marks entry, moderation, result publish | HAVE | 0126, 0168 |
| Student date sheet, hall ticket, result | HAVE | 0129, 0126 |

### Account (payroll) — Eternity HR
| EduVerse feature | Ours | Evidence / what's missing |
|---|---|---|
| Pay group, components, salary structure, update structure | HAVE | 0277 components/structures with effective dates |
| TDS, income tax, regimes, declarations | HAVE | 0278, 0322 tax compare, apps/hr declaration |
| Welfare (LWF) | HAVE | 0278 |
| Banks / organisation accounts | HAVE | bank files (0277), Finance bank |
| Flexible benefits (FBP) components + release | MISSING | reimbursement claims (0280) only |
| Pay cycle, lock days, process, payslip | HAVE | 0277 run draft -> calculated -> approved, 0321 pay frequency |
| Form 16 A/B | HAVE | 0278, 0294c |
| Mediclaim (apply, balance, admin view) | PARTIAL | claims (0280), 80D in tax; no mediclaim policy balance |
| Employee salary / declaration reports | HAVE | apps/hr reports |

### HR — Eternity HR
| EduVerse feature | Ours | Evidence / what's missing |
|---|---|---|
| Employee onboarding | HAVE | 0275, apps/hr onboarding |
| Onboard from Aadhaar (eKYC) | MISSING | only an aadhaar_verified flag (0275) |
| Shifts, shift policy, rotation | HAVE | 0276 standing assignments, rosters |
| Leave types, OD, quota, balance, apply on behalf | HAVE | 0276, 0663 |
| Leave clubbing rules | PARTIAL | sandwich rule (0276, 0286); "which leaves can combine" rule not found |
| Leave advance credit / negative balance | HAVE | allow negative (0276) |
| Substitute approval on leave | PARTIAL | substitution for schools (0111); faculty-chosen substitute who approves not found |
| Holidays, weekly off | HAVE | 0276 holiday calendars per location |
| Penalization policy (late marks -> deduction) | MISSING | late days counted (0283) but no penalty rule found |
| Calendar, punches, regularize, comp-off + approvals | HAVE | 0276, 0308, 0710 |
| Attendance summary | HAVE | 0283 |
| Separation (resignation, clearance, F&F) | HAVE | 0280, 0662, 0945 clearance |

### Hostel / Transport / Infra / Library — Eternity Operations
| EduVerse feature | Ours | Evidence / what's missing |
|---|---|---|
| Hostel session, settings (buildings/floors/rooms), roles | HAVE | 0315, 0909 |
| Apply window, application report, allocation | HAVE | 0909 booking windows, choices, auto/manual allotment |
| Hostel withdrawal list | PARTIAL | exit hooks (0656); a withdrawal request list not confirmed |
| Hostel machine records | HAVE | 0910 student machine attendance |
| Vehicles, routes, stops, crew | HAVE | 0023, 0317 |
| Vehicle seat matrix | PARTIAL | bus capacity (0023); seat-by-seat matrix not found |
| Transport vendors | PARTIAL | vendor as text on vehicle (0317); no vendor register with contacts |
| Student transport apply window, application, allocation | PARTIAL | office assigns riders; student application window not found |
| Campus / building / room configuration | PARTIAL | campuses (0049), facilities with building/floor text (0320) |
| Cameras (CCTV register, online count) | MISSING | not found |
| Room allocation to departments/staff/students | PARTIAL | facility booking (0320); standing allocation not found |
| Student/staff/hostel ID card reports | HAVE | 0089, 0107, 0831 |
| Library workspace (seat/room) booking | MISSING | no reading-room seat booking (we have full library + OPAC, which they lack) |

### Proctor (discipline, mentoring)
| EduVerse feature | Ours | Evidence / what's missing |
|---|---|---|
| Preliminary incident report (staff and student) | PARTIAL | discipline log by principal/class teacher (0249, src/app/dashboard/discipline); students cannot report; Desk 'incident' ticket kind (0349) |
| Severity configuration | MISSING | no severity on discipline_incident |
| Incident review -> committee -> corrective action, policy | PARTIAL | action_taken text (0249); Desk committees (0353) not linked |
| Mentees, counselling sessions | PARTIAL | 0251 (see Academic) |

### Student Account (fees) — CampusTwin fees + Eternity Finance
| EduVerse feature | Ours | Evidence / what's missing |
|---|---|---|
| Fee category, components, academic/hostel/transport fee config + demand | HAVE | 0041, 0066, 0069, 0329 |
| Discount coupons | MISSING | only mess coupons (0908) |
| Split payment | PARTIAL | instalments (0066); splitting one payment across accounts/heads not confirmed |
| Application fee | HAVE | 0177, 0864 |
| Lead (enquiry-stage) fee | MISSING | not found |
| Scholarship/relaxation configuration | HAVE | 0846 |
| Daily collection | HAVE | cashier day close (0648), Finance reports |
| Tally report | HAVE | apps/finance export |
| Bank account report | HAVE | Finance bank (0331) |
| Pending refunds, refund list, cancellation refunds | HAVE | 0649, refund step with approval |

### Support / Employee and student self-service — Eternity Desk
| EduVerse feature | Ours | Evidence / what's missing |
|---|---|---|
| Categories, authority groups, priorities, escalations | HAVE | Desk types/teams/SLA, 0905 stage deadlines |
| Grievance (staff and student) with review queues | HAVE | 0905, 0353 |
| Suggestion box (staff and student) | MISSING | no 'suggestion' ticket kind (kinds: request, complaint, grievance, incident) |
| Maintenance requests (staff and student) | HAVE | apps/ops maintenance, Desk requests |
| Support ticket report | HAVE | apps/desk reports |

### Student portal
| EduVerse feature | Ours | Evidence / what's missing |
|---|---|---|
| Today timeline with running class, room, teacher | PARTIAL | timetable + lectures exist; a live "today" timeline not confirmed |
| Attendance ring + under-75% course warning | HAVE | attendance shortage per course (0131/0132) |
| Time table, attendance request, fee demand/pay, registration, date sheet, hall ticket, result, courses | HAVE | CampusTwin student screens |
| Hostel and transport application + status | PARTIAL | hostel booking (0909) yes; transport application no |
| Report an incident (student) | MISSING | see Proctor |

### Where we are clearly ahead (EduVerse shows none of it)
Schools edition; real library (circulation, OPAC); Finance books; Alumni; Placement; Desk e-office; online exams with
monitoring; NAAC/NIRF/UGC reports; APAAR/ABC; transcripts with QR; multi-campus group control; mess; front desk/visitors;
gate passes; parent portal.

## (5) What we lack, ranked (owner to decide; edition in brackets)
1. Answer-sheet scanning + on-screen evaluation: scanner app (OMR roll/paper bubbles, misread review, offline queue),
   anonymised copy viewer with tick/cross/half/comment tools, marking scheme + model answer, per-copy flags (second
   evaluation averaging, moderator, unfair means -> incident). Our coded scripts and central valuation (0166, 0193) are the
   base. [college, university]
2. Reservation for admissions: vertical/horizontal categories, reservation policy, category-wise seats and merit, intake
   per programme per round, reservation breakdown report; plus programme eligibility policy. [college, university;
   schools only for RTE, which the owner dropped]
3. Plain-English filters on report tables shown as editable chips, plus saved views, pivot chart and scheduled email
   exports on one shared table component. [all editions; AI part last per roadmap]
4. Discipline workflow for colleges: incident reported by staff or student, severity configuration, review by
   committee, corrective action, policy; link to exam unfair-means. [college, university; schools have the log]
5. Mentor counselling forms with approval and a counselling policy/report. [college, university]
6. Board of Studies, lesson plan propose -> approve, group change requests and group coordinators, course collaboration.
   [college, university]
7. Student transport application window with seat matrix and allocation; vendor register. [all editions]
8. HR: onboarding from Aadhaar eKYC, late-mark penalization policy, leave clubbing rules, faculty-chosen substitute
   approval, flexible benefit plan, mediclaim balance. [all editions; FBP mostly college/university]
9. Fees: discount coupons, lead (enquiry) fee. [all editions]
10. Suggestion box in Desk (staff and students). [college, university]
11. Attendance capping policy (cap on OD/leave credit) and Bloom skill set / knowledge category in OBE. [college, university]
12. Infra: CCTV camera register, standing room allocation to departments; library workspace (seat/room) booking.
    [college, university]
13. Passkey and WhatsApp OTP sign-in. [all editions]
