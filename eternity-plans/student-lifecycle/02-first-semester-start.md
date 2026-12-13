# Chapter 2: Starting the first semester

From the day the enrolled student arrives for orientation to the end of the first month of semester 1.

Setting: a private or autonomous college affiliated to a state university, CBCS under NEP 2020 (4-year UG with major/minor,
AEC/SEC/VAC/MDC courses, ABC credits). Where a university campus or a school works differently, a short note says so.

Owner rules applied when marking our product:
- CampusTwin is for students, parents and faculty (academic side). Office work (fees desk, hostel allotment, mess, transport,
  library desk, gate, ID printing) belongs in the Eternity products: Finance, Operations, Desk, HR.
- Edition fit per feature: mark what a school, college and university each need; never "all editions" by default.
- Product status marks: **HAVE** (one path as evidence), **PARTIAL** (what is missing), **MISSING**, **WRONG PRODUCT**
  (built, but in the product the owner rule says it should not live in).

Checked read-only on 10 Dec 2026 against `supabase/migrations/` (0001 to 0905), `src/app/dashboard/*`, `apps/ops`, `apps/finance`,
`apps/desk`, `eternity-plans/` and `docs/campustwin/roadmap.md`. Nothing was built or run.

---

## 0. The first month at a glance

| When | What happens (real life) |
|---|---|
| 2 to 4 weeks before classes | University/college academic calendar published; fee structure for semester 1 sent; hostel application window; transport route form |
| Week 0 (the week before classes) | Hostel check-in, mess starts; ID cards printed; portal logins sent to students and parents; course registration opens; anti-ragging undertakings collected |
| Week 1 | Orientation / student induction programme (UGC "Deeksharambh", usually 1 to 3 weeks for first years); sections and lab batches published; timetable published; first classes; mentors named |
| Week 2 | Registration closes; elective allotment; add/drop window; first mentor meeting; library cards activated, first issue; bus passes issued; clubs fair |
| Week 3 | Add/drop closes; advisor approves registration slips; course lists frozen; first assignment set; anti-ragging squad visits continue |
| Week 4 | First fee instalment due date passes; late fee starts; first attendance report to parents; first class test (CIA-1) announced; first assignment due |
| End of month | Defaulters list (fees, registration, attendance under 75%); late joiners still arriving (counselling rounds, spot admissions) |

Late arrivals are normal: in Indian colleges admissions run in rounds (state CAP counselling, management quota, spot rounds,
CUET-based university rounds) so 5 to 15 percent of the class joins 1 to 6 weeks after classes start. Every step below has to
work for someone who joins late.

---

## 1. Academic calendar published

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| University (affiliating) | Publishes the university academic calendar: semester start/end, end-semester exam window, result dates, vacations | 1 to 3 months before semester | University calendar PDF/circular | Affiliated colleges must fit inside it; autonomous colleges set their own but stay near it | College calendar is guessed and changed later; students plan travel wrongly |
| Academic office / registrar (dean academics) | Makes the college calendar: class start, induction, registration and add/drop dates, CIA-1/2/3 windows, last working day, holidays, fests | 2 to 4 weeks before | College calendar; holiday list (state + institution); number of instructional days (UGC: 90 per semester minimum) | Must count working days; Saturday working or not; festival holidays differ by state | Teachers cannot plan; CIA clashes with fests |
| Exam cell (COE) | Fixes CIA windows and end-semester dates in the calendar | Same | Exam plan | Exam cell owns exam dates; academic office owns teaching dates | Exam dates moved later cause clashes with holidays |
| Principal / academic council | Approves and publishes | Before week 0 | Approved calendar, circular | Mid-semester changes (rain holidays, elections, strikes) need a revised calendar and notice | Students and parents get several versions on WhatsApp |
| Student, parent | Read it on the portal / notice board | Week 0 onward | - | Parents plan visits and travel | - |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Calendar of events (holiday, exam, event) per institution, class or section; seen by students and parents | HAVE | `src/app/dashboard/calendar/page.tsx` (table `event`) |
| Semester dates (starts, ends, registration opens/closes, late window, add/drop, withdraw-by) | HAVE | `supabase/migrations/0213_semester_registration.sql`, `0219_withdraw_and_redo.sql`, `0470_cbcs_registration.sql` |
| Holiday clash with exams warned | HAVE | `supabase/migrations/0673_link_holiday_exam_clash.sql` |
| Calendar as one approved, versioned, published document (draft, approve, publish, "revised on" notice, PDF), with instructional-day count | PARTIAL | Events are added one by one; no approve/publish step, no version or "what changed" notice, no working-day count against the UGC 90-day minimum |
| University calendar pushed down to affiliated colleges | MISSING | Multi-campus universities share data, but there is no "university calendar that colleges inherit" |

---

## 2. Semester fee structure, how it is shared and split

Real practice in a private college:
- Fee is fixed per programme and year (tuition, development, exam, university affiliation/enrolment fee, library, lab,
  sports, student welfare, caution deposit (refundable), alumni fee once, ID card, insurance).
- Charged per semester (most) or per year in 1 to 3 instalments. First instalment is often already paid at admission
  (chapter 1); the rest is due in week 3 to 6.
- Hostel, mess and transport are separate bills, often to separate accounts (hostel may be a trust or a contractor).
- Concessions: management/merit concession, sibling, staff ward, sports quota, single girl child, freeship for
  SC/ST under state scheme (college may not collect at all, waits for government money).
- Scholarships: post-matric (state), NSP central schemes, minority, private trusts. Money comes months later; colleges
  either collect and refund, or collect only the student's share ("sponsor share").
- Education loan: bank wants a fee letter / bonafide-cum-fee certificate with the year-wise fee schedule; bank pays the
  college directly by demand draft or NEFT, often late.

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| Accounts / finance head | Sets fee heads and amounts per programme/year/category; instalments and due dates; late-fee rule | Before admissions; locked before billing | Fee structure approved by governing body (and fee regulatory committee in some states) | Different structure for management vs. merit quota, NRI, lateral entry | Wrong bills; refunds and re-billing |
| Accounts | Raises semester-1 bills (demands) for every enrolled student | Week 0 to 1 | Bill per student: heads, concession, sponsor share, due date | Late joiners billed when they join (pro-rata or full, institution decides) | Students cannot pay; reconciliation mess |
| Accounts | Applies concessions and scholarships | Before or soon after billing | Concession orders, scholarship sanction, caste/income certificates | Concession granted after bill: credit note, not a new bill; scholarship rejected later: student owes it again | Student pays full and asks for refund |
| Student, parent | See bill, pay online (UPI/card/netbanking), or at the counter (cash, DD, cheque), or via loan | Week 1 to due date | Receipt | Part payment; pay several bills at once; cheque bounce | Late fee |
| Parent | Asks for a fee letter for the bank loan | Week 0 to 2 | Request, then letter with number | Office checks, issues or declines | Loan disbursal late, so fee late |
| Accounts | Late fee after grace days; reminders; fee extension on request (approved by principal) | After due date | Late fee rule, extension list | Extension stops late fee; sponsor share never gets late fee | Defaulters list |
| Exam cell / academic office | Consequences of non-payment: registration blocked or "provisional", hall ticket held, results withheld | From the due date onward | Holds list | Most colleges do NOT block portal or class attendance (illegal to stop classes in many states); they block exam forms and hall tickets | Student cannot sit CIA or end-sem |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Fee heads, structures per class/programme, "once" vs "split" heads, instalments with due dates | HAVE | `supabase/migrations/0066_fees_instalments_concessions.sql`; Finance side `0329_fin_fees.sql` |
| Structure locked once billed | HAVE | `0645_fee_structure_lock.sql` |
| Concessions (percent / amount / sibling) | HAVE | `0066_fees_instalments_concessions.sql` |
| Scholarships: admin in Finance, student applies in CampusTwin | HAVE | `0846_scholarships.sql`, `apps/finance/src/app/(app)/scholarships` |
| Sponsor / government share not counted as student's due, no late fee, no blocks | HAVE | `0647_fee_sponsor_student_reminders.sql` |
| Late fee rule (grace, fixed or per week/month, cap), nightly; skips extensions | HAVE | `0069_fees_late_transport_finance.sql`, `0642_fee_late_reminders_sync.sql` |
| Transport fee from route; hostel rent per month from allocation; mess bills monthly | HAVE | `0069_...` (route.annual_fee), `0646_fee_joiner_hostel_rent.sql`, `0316b_ops_mess_month_end.sql` |
| Mid-year joiner billed pro-rata or full | HAVE | `0646_fee_joiner_hostel_rent.sql` (fee_bill_joiner) |
| Loan payments (mode 'loan') and fee letters on request (college/university only) | HAVE | `0071_fee_letters_and_loans.sql`, `0642_...` |
| Online payment, pay several bills at once | HAVE | `0098_online_payments.sql`, `0801_fee_pay_several_bills.sql` |
| Refundable caution deposit head | HAVE | `0642_...` (is_deposit), `0670_link_fees_handoff.sql` |
| Registration blocked while fees overdue (unless relaxed); hall tickets held | HAVE | `0213_semester_registration.sql`; `0129_hall_tickets.sql` |
| Fee desk work (heads, bills, receipts, day close) | WRONG PRODUCT, being fixed | Office fee screens still in `src/app/dashboard/fees`; merge to Finance in progress (`eternity-plans/fee-merge-plan.md`, `0866_ct_fee_writers.sql`). Students/parents should keep only "my bills, pay, receipts, letters" in CampusTwin |
| Hostel fee as an annual/semester upfront charge (how most colleges bill), not only monthly rent | PARTIAL | Only monthly pro-rata rent (`fees.hostel_rent`); no "semester hostel fee on allotment" option, no hostel caution deposit tied to allotment |
| Fee shown as a semester-wise schedule (sem 1 to sem 8) for loans and parents' planning | PARTIAL | Fee letters exist; no student-facing "whole-programme fee schedule" view |

---

## 3. Course registration for semester 1

Real practice: in semester 1 most courses are fixed core (major), plus AEC (English/MIL), VAC (environment, Indian knowledge
system), and 1 or 2 choices: minor stream, multidisciplinary course (MDC) from another department, SEC. Some colleges let
first-years register at the counter on paper because logins are not yet working. Audit courses (no credit, attendance only)
are common at universities and IIT-style institutions, rare in affiliated colleges.

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| Academic office / exam cell | Opens semester registration with dates: opens, closes, late window with fine, add/drop opens and closes | Week 0 | Courses offered per programme with credits, seat limits, slot | Seat limits on popular MDC/minor courses; open electives across departments | Students register on paper; data entered later with errors |
| HoD | Confirms courses offered and teachers available; sets seat limits for electives | Week -1 to 0 | Offered course list | A course with no teacher yet is withdrawn or kept with "staff to be named" | Elective cancelled after students chose it |
| Student | Registers for the semester; core added automatically; chooses electives (direct or by ranking preferences) | Week 0 to 2 | Registration slip: courses, credits | Must meet minimum and maximum credits; prerequisites (rare in sem 1); timetable clashes | Late fine; late window; after that only office |
| Office | Allots preference-based electives (merit or first-come) | End of week 1 | Allotment list | Sem 1 has no CGPA, so merit means entrance or class 12 marks | Students sit in wrong class for a week |
| Faculty advisor (class advisor) / HoD | Approves each student's slip | Week 2 to 3 | Approved slip | Advisor rejects wrong credit totals; prerequisites missing only office can approve | Unapproved slips at the end of add/drop; exam registration blocked later |
| Student | Add/drop: changes a wrong elective, takes a waiting-list seat | Week 2 to 3 | Changes recorded with dates | After add/drop only withdraw ("W" grade) | Stuck with wrong elective all semester |
| Students who never register | Office registers them in bulk (core) and chases them | End of week 3 | Defaulter list per section | Usually late joiners, fee defaulters, absentees | Not on attendance lists; no hall ticket |
| Audit courses | Student registers as audit; attends, no grade (or "AU") | Same window | - | Not counted in credits or SGPA | - |
| Exam cell | Freezes registrations; course rolls go to teachers | Week 3 | Course roll lists | Changes after freeze need dean approval | Mark sheets do not match rolls |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Programme structure: courses per semester with credits and kind (core, elective, lab, AEC, SEC, VAC, project) | HAVE | `0119_higher_ed_structure.sql` |
| Semester registration with dates, late window with fine, holds (fees, library, office) and reason shown | HAVE | `0213_semester_registration.sql`; UI `src/components/courses/semester-registration.tsx` |
| Core added automatically; electives by choice group; seat limits; shared seats across programmes | HAVE | `0122_course_registration.sql`, `0218_registration_options.sql` |
| Electives by preference with allotment runs | HAVE | `0218_registration_options.sql`, `0221_registration_gaps.sql` |
| Waiting list with automatic promotion when a seat frees | HAVE | `0470_cbcs_registration.sql` (course_waitlist) |
| Timetable clash check (off / warn / block) | HAVE | `0470_cbcs_registration.sql` |
| Add/drop window with opening date and change history | HAVE | `0470_cbcs_registration.sql` |
| Minimum and maximum credits | HAVE | `0216_min_credits.sql` |
| Advisor (class teacher) / HoD / office approves the slip; section board of who has not registered | HAVE | `0213_semester_registration.sql` |
| Open/cross-department electives, MOOC/SWAYAM credits, ABC upload list | HAVE | `0470_cbcs_registration.sql` |
| Section change mid-registration handled | HAVE | `0221_registration_gaps.sql` (point 5) |
| Audit course (registered, attended, no credit, "AU" on transcript) | MISSING | course kind has no 'audit'; no audit flag on a registration |
| Merit for semester-1 allotment from entrance / class 12 marks (no CGPA yet) | PARTIAL | Allotment orders by CGPA or by who ranked first; first-years have no CGPA, so only first-come works |
| Reminder to students who have not registered as the close date nears | PARTIAL | Board shows them to staff; no automatic reminder to the student and parent found |

---

## 4. Section and batch allotment

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| Academic office / HoD | Divides the year into sections (A, B, C) by roll order, alphabet, or mixed by gender/medium/marks | Week 0 | Section lists, roll numbers | Late joiners go to the smallest section; requests to be with friends | Teachers do not know whom to mark |
| HoD / lab in-charge | Splits each section into lab batches (B1, B2, B3) | Week 0 to 1 | Batch lists | Lab capacity decides batch size | Labs overcrowded |
| Student | Asks to change section (timing, friend, hostel distance) | Week 1 to 3 | Request with reason | HoD approves; changes registrations and attendance history | Attendance split across two sections |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Sections, students per section, girls/boys counts | HAVE | `0823_section_gender.sql`, `src/app/dashboard/students` |
| Lab batches within a section | HAVE | `0200_attendance_parts.sql` |
| Moving a student between sections (registrations follow) | HAVE | `0221_registration_gaps.sql` |
| Bulk "divide into sections" tool (by alphabet / balanced by gender / marks) and roll-number generation rule | PARTIAL | Students are placed one by one or by CSV import; no balancing tool found |
| Student request to change section with HoD approval | MISSING | Office moves; no request flow |

---

## 5. Timetable, classrooms and labs

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| Timetable coordinator | Collects each course's L-T-P hours, teacher allotment, room/lab needs; builds the timetable | Week -2 to 0 | Workload sheet, room list with capacity | Combined classes (MDC across programmes), lab batches in parallel, visiting faculty only on certain days | First week runs on a "temporary timetable" |
| HoD | Allots courses to teachers (workload) | Week -3 to -1 | Workload per teacher (UGC 14 to 16 hours for assistant professors) | Faculty not yet appointed: "staff to be named" or guest faculty | Classes not held in week 1 |
| Timetable coordinator | Allots rooms and labs, checks clashes (teacher, room, section, elective groups) | Same | Room grid | Elective timetable must not clash with core of any taking programme | Students miss classes |
| Principal | Approves and publishes; revised versions follow in week 2 to 3 after add/drop | Week 0 to 3 | Published timetable, revision notice | Every revision must reach students and teachers | Confusion; attendance marked in the wrong slot |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Weekly timetable per section; students/parents see their own | HAVE | `0034_timetable.sql`, `src/app/dashboard/schedule/page.tsx` |
| Generator with lesson groups (combined/split), rooms, blocked periods | HAVE (schools) / PARTIAL (colleges) | `0175_timetable_generator.sql`, `0181_timetable_review.sql`. Generator says schools; college elective groups across programmes and lab batches in parallel need checking |
| Teacher allotment / workload with L-T-P and parts | HAVE | `src/app/dashboard/workload/page.tsx`, `0160_...`, `0223_workload_parts.sql` |
| Rooms and labs as a master (capacity, type, building) with room clash and utilisation | PARTIAL | Room is free text (`room text` in `0181`); no capacity check against registered students |
| Course with no teacher yet ("to be named"), visible to HoD as a gap | PARTIAL | No explicit "vacant" teacher state found |
| Timetable versions with "changed from" notice to affected students | MISSING | Saving overwrites; no revision notice |

---

## 6. The first class

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| Faculty | Sees allotment (course, section, batch, room, slots) and class list | Week 0 to 1 | Teaching allotment, course roll | Roll keeps changing until add/drop closes; late joiners appear | Teacher keeps a paper register |
| Faculty | Takes first attendance (per period/lecture) | Day 1 | Attendance per lecture | Students not yet registered are present but not on the list; mark later or not at all | 75% rule disputes later |
| Faculty | Introduces course plan: syllabus units, lecture-wise plan with dates, COs and their PO mapping, assessment scheme (CIA weights), textbooks | Week 1 | Course file / course plan, CO list | NAAC/NBA require a course file per course with CO, plan vs. actual | Accreditation evidence missing |
| Faculty | Shares notes, slides, reading links; opens course announcements | Week 1 onward | Materials | WhatsApp groups are what really happen; product must be easier | Material scattered |
| HoD | Checks teachers have course plans and are taking classes | Week 2 | Plan vs. covered | - | Syllabus lag found only at end |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Teacher's lectures and class list of registered students; mark attendance per lecture, part and batch | HAVE | `src/app/dashboard/lectures/page.tsx`, `0123_lecture_attendance.sql`, `0200_attendance_parts.sql` |
| Per-subject 75% rule, shortages, condonation | HAVE | `0205_attendance_rules_per_subject.sql` |
| Syllabus units/topics, lecture log (topics covered), materials per lecture | HAVE | `0199_lessons.sql`, `src/app/dashboard/lessons/page.tsx` |
| Course board (announcements, resources, doubts) | HAVE | `0227_course_board.sql` |
| COs, CO-PO mapping, attainment | HAVE (office/IQAC side) | `0270_accreditation.sql`, `0490_obe_depth.sql`, `src/components/accreditation/course-outcomes.tsx` |
| Course plan: lecture-wise PLANNED dates and topics, plan vs. actual lag, assessment scheme shown to students on day 1 | MISSING | Lessons log what was covered; no planned schedule; COs not shown to students on the course page |
| Attendance of a late registrant: lectures before their registration counted as "not enrolled", not absent | PARTIAL | Not verified; attendance is marked for "students registered in that course" at the time, so earlier lectures probably do not count against them, but there is no explicit "joined on" rule |

---

## 7. Mentor / faculty advisor

Real practice: UGC and NAAC expect a mentor-mentee system (one teacher per 15 to 25 students). Mentor is named in week 1 to 2,
meets mentees in week 2 to 3 (introduction, background form, career goals), keeps a mentor diary, flags students at risk,
talks to parents. Class advisor (one per section) handles registration approval, attendance warnings, leave.

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| HoD | Names mentors and class advisors | Week 1 | Mentor list | Teacher leaving mid-year: reassign | Nobody owns at-risk students |
| Mentor | First meeting; student fills a profile (background, health, hobbies, goals) | Week 2 to 3 | Mentee profile, meeting record | Students skip meetings | NAAC evidence missing |
| Mentor | Monthly meetings, notes, parent contact | Every month | Mentor diary | Confidential notes (counselling referrals) | - |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Named mentor per student (default: section's class teacher), mentor's mentee list, counselling notes | PARTIAL | `0251_higher_ed_dashboards.sql` (student_mentor, set_student_mentor, he_mentees), panel `src/components/dashboards/higher-ed/panels.tsx`. No screen found that calls `set_student_mentor` (HoD cannot assign in the app); no bulk assignment; student cannot see who their mentor is; no meeting scheduling or attendance; no mentee profile form |
| Owner decision | Note | "Mentor-mentee records" was on the Cyborg list and the owner left it out for now (`eternity-plans/build-later.md` line 27). Keep the basic mentor; do not expand without asking |

---

## 8. Library membership and first issue

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| Librarian | Makes every new student a member (usually automatic from the admission list); card = ID card barcode | Week 1 | Member list, borrowing limit by category (UG 2 to 4 books) | Late joiners added later | Student cannot borrow in week 1 to 2 |
| Student | Library orientation; first issue | Week 1 to 3 | Issue record, due date | Book bank / textbooks for SC/ST students for the whole semester | - |
| Student | E-resources login (NDLI, N-LIST, Delnet) | Week 2 | Credentials | - | - |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Catalogue, issue/return, fines, rules per branch, door visit log, RFID | HAVE (Operations) | `0318_ops_library.sql`, `apps/ops/src/app/(app)/library` |
| OPAC search, holds, e-library links for students | HAVE | `0847_library_opac.sql`, `src/app/dashboard/library` |
| Students are members automatically; ID card QR identifies them | HAVE | `0089_id_cards.sql`, `0318_ops_library.sql` |
| Book bank (semester-long issue for eligible students) | MISSING | Not found |
| Library desk inside CampusTwin | WRONG PRODUCT | `src/app/dashboard/library/desk` (office work; Operations has it) |

---

## 9. ID card and gate

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| Admin office | Prints ID cards (photo, roll, programme, blood group, validity, QR) | Week 0 to 2 | Card | Photo missing; late joiners; lost card reissued for a fee | Security cannot verify students; library/mess cannot scan |
| Security | Checks cards at the gate; visitors logged | From day 1 | Gate log | Hostellers' out/in against passes | - |
| Student | Digital card on phone until the plastic card arrives | Week 0 | - | - | - |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| ID card with QR, reprint, lost card revoke, public check | HAVE | `0089_id_cards.sql`, `src/app/dashboard/id-card/page.tsx` |
| Gate scan of student card, visitors | HAVE | `0110_staff_attendance_and_gate_scan.sql`, `apps/ops/src/app/(app)/gate` |
| Office printing and gate scanning inside CampusTwin | WRONG PRODUCT | `src/app/dashboard/gate-scan`, office print in `id-card`; belongs in Operations. Student/parent digital card stays in CampusTwin |
| Lost-card reissue fee raised automatically | MISSING | Not found |

---

## 10. Hostel: application, allotment, waiting list, check-in, swaps, vacating (detailed)

### 10.1 Real-life workflow

| # | Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|---|
| 1 | Hostel office (chief warden) | Opens the hostel application window; publishes rules, room types (single/double/triple, AC/non-AC), fees, eligibility | With admission offers, 3 to 6 weeks before classes | Notice; fee per room type; rules | Eligibility: distance from home (e.g. over 50 km), first-years first, girls' hostel reserved seats, category quota, medical need, sports | Students rent outside, then ask mid-semester |
| 2 | Student / parent | Applies: room-type preferences in order, roommate request, diet, medical needs, guardian details, local guardian | Window, 1 to 3 weeks | Application, address proof, medical certificate, photo, anti-ragging and hostel undertakings (student and parent) | Incomplete applications; wrong gender hostel picked | Goes to waiting list end |
| 3 | Hostel staff (in Operations) | Review: verify eligibility and documents; approve, reject with reason, or ask for more | Rolling, or in one batch after the window | Review notes | Reject if within local limit, discipline history (seniors), fee dues from last year | Students left waiting |
| 4 | Hostel office | Ranks approved applicants (merit, distance, first come, category) and allots by preference while beds last; the rest go to a RANKED WAITING LIST per hostel and room type | End of window | Allotment list; waiting list with positions | Seats held for later counselling rounds (late admissions) | Allotment done by hand on Excel |
| 5 | Student | Accepts the offer and pays hostel fee + caution deposit (+ mess advance) by a deadline (3 to 7 days) | After offer | Payment receipt | Does not confirm: offer lapses; bed goes to the next on the waiting list automatically | Bed held empty for weeks |
| 6 | System / hostel office | When a bed frees (lapsed offer, cancellation, withdrawal, vacate, new rooms) the first person waiting for that hostel/room type gets an offer with a new deadline | Any time | Waiting list moves | Waiting student already found outside housing and declines: next one | - |
| 7 | Warden | Room and bed allotment: room number, bed, roommates (by preference, same programme/year, or random to mix regions) | Before check-in | Room list | Roommate requests honoured only if both ask; seniors not with first-years (anti-ragging) | Chaos on arrival day |
| 8 | Student | Check-in: shows ID and receipt, signs room inventory (bed, mattress, table, chair, cupboard, fan keys), gets keys, biometric enrolment for night attendance | Week 0 | Check-in record, inventory sheet | Arrives late; no fee paid ("provisional check-in" by warden) | No proof of damage at check-out |
| 9 | Student | Asks for a room change or a swap with another student | Week 2 onward | Request with reason | Mutual swap: both must agree; warden approves; one-off charge if upgrading room type | Fights; informal swaps nobody records |
| 10 | Warden | Night roll, passes, complaints | Daily | Roll, passes | - | - |
| 11 | Student | Vacates: end of year, leaving, or expelled | End of year / any time | Check-out inventory, damages, key return, no-dues | Damage charged from deposit; deposit refunded | Bed blocked; deposit refund delayed |
| 12 | Accounts | Bills hostel fee per semester/year; late fee; refunds on leaving per policy | Each term | Bills | Late payers: warning, then late fee, then possible eviction notice (rarely executed in semester) | - |

Real behaviour to plan for: students who never confirm; parents who call to "hold" a bed without paying; students who
swap informally; late payers allowed to stay "until the scholarship comes"; seniors overstaying into the new year's
allotment; first-year girls' hostel full while boys' has empty beds.

### 10.2 Our product

| Step | Status | Evidence / what is missing |
|---|---|---|
| Hostels, blocks, floors, rooms, beds; block-level staff scopes | HAVE (Operations) | `0315_ops_hostel.sql`, `apps/ops/src/app/(app)/hostel/rooms` |
| Direct allotment of a bed to a student; gender rule; only active students; audit trail | HAVE | `0315_ops_hostel.sql` (ops_hostel_allot), `0650_ops_hostel_rules.sql` |
| Move (room change) linked to a student's room-change request | HAVE | `0315_ops_hostel.sql` (ops_hostel_move, request kind 'room_change'); student raises it from `src/app/dashboard/hostel/family-actions.ts` |
| Check-in / check-out desk log, visitors | HAVE | `0315_ops_hostel.sql` (hostel_checkin_log), `apps/ops/src/app/(app)/hostel/desk` |
| Vacate; on student exit the bed is freed | HAVE | `0315_ops_hostel.sql` (ops_hostel_vacate), `0656_ops_on_student_exit.sql` |
| Night roll, passes (parent OK for schools), late-return alerts | HAVE | `0202_hostel_library.sql`, `0650_ops_hostel_rules.sql` |
| Hostel rent billed from allocation (monthly, pro-rata) | PARTIAL | `0646_fee_joiner_hostel_rent.sql`; no upfront semester/annual hostel fee or caution deposit on allotment; no room-type price |
| Application window, eligibility rules, preferences, documents, undertakings | MISSING | No hostel application table or screen anywhere |
| Review queue in Operations (approve / reject with reason / ask for more) | MISSING | - |
| Ranked waiting list per hostel and room type, offer with deadline, auto-lapse, auto-promotion when a bed frees | MISSING | The same pattern exists for courses (`course_waitlist`, `0470_cbcs_registration.sql`) and can be copied |
| "Pay to confirm" the hostel offer | MISSING | Pattern exists for electives (`0470`, pay to confirm) |
| Room types (AC/non-AC, single/double) with different fees | MISSING | `hostel_room` has beds and floor only |
| Roommate preference; student sees roommates | MISSING / not found | - |
| Mutual swap of two students in one step | PARTIAL | `ops_hostel_move` moves one person to a free bed; a swap needs a free bed in between |
| Room inventory signed at check-in and checked at check-out, damage charged to deposit | MISSING | - |
| Hostel allotment screens inside CampusTwin | WRONG PRODUCT | `src/app/dashboard/hostel/actions.ts` (addHostel, addRoom, allocate, moveOut, inventory); Operations already has these. Keep only the student/parent side in CampusTwin |

---

## 11. Mess: start, daily coupons, closures, guests, vendor billing (detailed)

### 11.1 Real-life workflow (owner's target model: digital coupons in CampusTwin)

| # | Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|---|
| 1 | Operations (mess in-charge) | Sets up messes, menus, meal timings, rates (per meal or monthly), diet types; links each hostel to a mess | Before week 0 | Menu, rates, contract with mess vendor | Veg/non-veg/Jain counters; separate girls' mess | Mess opens without counts |
| 2 | Hostel allotment | Every checked-in hosteller is enrolled in a mess plan from check-in date (day scholars can buy a plan or single meals) | Check-in | Mess plan | Late joiner enrolled from arrival day | Student eats without record |
| 3 | Student | Holds all their coupons in CampusTwin: one coupon per meal per day of their plan | Throughout | Coupon list | - | - |
| 4 | System | Each day's coupons unlock at 12:00 AM and expire at the end of that day; unused coupons are not carried forward (unless the institution allows rebate) | Daily | Coupon state: locked, open, used, expired, void | - | - |
| 5 | Student | At the counter shows the coupon QR; mess staff scan; coupon is used once | Each meal | Scan log | Screenshot shared with a friend: second scan refused as "already used"; QR rotates every few seconds and shows the student's photo to staff | Without single use, coupons get shared |
| 6 | Student | Skips a meal ahead of time (cutoff hours) or goes home on a pass: coupons for those meals void, counted for rebate | Before cutoff | Skip record, pass | Rebate only for 3+ consecutive days away (common rule) | Vendor cooks for absent students |
| 7 | Operations | Declares mess holidays/closures (festival, vacation, repairs) or a special meal; all coupons for those meals become void and students are told | Ahead of the date | Closure notice | Partial closure (only dinner); one mess closed, students moved to another | Students turn up to a closed mess |
| 8 | Student / warden | Guest coupons: student buys guest meals (parent visit) paid now or added to their bill | Any day | Guest coupon | Limit per day | - |
| 9 | Mess vendor / Operations | Daily counts per meal from scans (and expected counts from open coupons for cooking) | Daily | Counts report | Sick meals delivered to rooms | Food waste |
| 10 | Operations + Finance | Month end: student mess bills (flat or per meal, rebates) and the vendor's bill from counts x contract rate, checked and paid | Monthly | Student bills; vendor invoice | Disputes over counts | Vendor unpaid; student bills wrong |
| 11 | Accounts | Late mess dues: reminder, late fee; repeated non-payment: coupons suspended after notice (institution's choice) | Monthly | - | Never stop food without the warden's approval | - |

### 11.2 Our product

| Step | Status | Evidence / what is missing |
|---|---|---|
| Messes, settings (per-meal or flat billing, rates, rebate days, guest rate, skip cutoff), weekly menu | HAVE (Operations) | `0316_ops_mess.sql`, `apps/ops/src/app/(app)/mess/menu` |
| Mess plan per student (meals bitmask), enrol a whole hostel at once | HAVE | `0316_ops_mess.sql` (ops_mess_enrol_hostel) |
| Counter marking by scanning the ID card; "already served" stops a second meal; casual meal if not on plan | HAVE (different model) | `0316_ops_mess.sql` (ops_mess_scan). Uses the plastic ID card or admission number, not a coupon |
| Student/parent skips a meal before cutoff; sick meals | HAVE | `0316_ops_mess.sql` (mess_skip_meal), `src/app/dashboard/hostel/family-actions.ts` |
| Away on a pass counts for rebate | HAVE | `0650_ops_hostel_rules.sql` (point 5), `0316b_ops_mess_month_end.sql` |
| Guests added by mess staff, billed to a student or paid cash | HAVE | `0316_ops_mess.sql` (ops_mess_guest_add) |
| Daily counts, month close, student bills posted to Fees | HAVE | `0316_ops_mess.sql` (mess_counts, mess_close_month, mess_post_bills) |
| Digital coupons held by the student in CampusTwin; unlock at 12 AM; expire end of day; states used/expired/void | MISSING | No coupon table or screen anywhere |
| Single-use rotating QR on the student's phone, photo shown to the scanner | MISSING | Scan returns name and diet only; anyone with another's card or number can be served |
| Mess holidays / closures that void coupons and notify students | MISSING | No closure table; meal sheets do not know about closures |
| Guest coupons bought by the student | MISSING | Only staff add guests |
| Vendor (contractor) bill from counts x contract rate, sent to Finance purchase bills | PARTIAL | Counts and stock issues exist; no vendor contract rate or vendor bill. Note: owner left "hostel mess billing" out of the Cyborg list (`build-later.md` line 27), but student mess bills already exist |
| Suspending coupons for long unpaid dues, with warden approval | MISSING | - |

---

## 12. Transport pass and route

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| Student / parent | Applies for transport: stop, shift | Before week 0 to week 2 | Form | New stop requests; route full | Travels by own means, asks for refund later |
| Transport in-charge | Assigns route and stop; issues bus pass | Week 0 to 2 | Rider list, pass | Mid-semester change of stop | Crew cannot check riders |
| Accounts | Bills transport fee | With instalments | Bill | Half-year use pro-rata | - |
| Parent | Live bus tracking, delay alerts | Daily | - | - | - |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Routes, stops, riders, crew, live tracking, alerts | HAVE | `0023_transport_schema.sql`, `apps/ops/src/app/(app)/transport` |
| Bus pass per rider per year, scan/verify, inactive when the student leaves | HAVE | `0317_ops_transport.sql`, `0651_ops_library_transport.sql` |
| Transport fee from route | HAVE | `0069_fees_late_transport_finance.sql` |
| Student/parent applies for transport (stop, shift) and change-of-stop requests, with a seat check | MISSING | Office assigns riders directly |
| Transport office screens in CampusTwin | WRONG PRODUCT (partly) | `src/app/dashboard/transport/riders`, `conductor` |

---

## 13. Learning material access (LMS)

| Who | What | When | Notes |
|---|---|---|---|
| IT / academic office | Creates course spaces for every registered course automatically | Week 1 | Rolls change until add/drop: access must follow registration |
| Faculty | Posts notes, slides, videos, links; announcements | Week 1 onward | WhatsApp is the real competitor |
| Student | Opens course page, downloads, asks doubts | Daily | Must work on phone with weak network |

**Our product**: HAVE. Course board per course per semester follows registrations (`0227_course_board.sql`); lecture
materials (`0199_lessons.sql`); homework files in CampusTwin storage (`0233_homework_files.sql`; Drive / OneDrive storage removed in 0998-0999);
online tests (`0201_tests.sql`); e-library (`0847_library_opac.sql`). PARTIAL only for video lectures (links only, no hosting:
fine, owner decides storage).

---

## 14. Student portal and parent portal: first login and 2-step sign-in

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| IT / office | Creates student logins (college email or personal email) and parent access (code slips or email) | Week 0 | Login list, parent codes | Wrong email at admission; shared family phone; parents with no email | Students register on paper; parents call the office |
| Student / parent | First sign-in, set password or use Google/Microsoft; second step (passkey or authenticator) | Week 0 to 2 | - | Lost phone: backup codes; office resets the second step | Locked out on registration day |
| IT / class advisor | Chases students and parents who have not signed in | Week 2 to 4 | "Not signed in yet" list | Some parents never log in: SMS/WhatsApp fallbacks | Notices unread; parents surprised at attendance shortage |
| Parent | Asks for attendance (the most common parent question in month 1) | Week 2 onward | Attendance by course, absence alerts | Colleges: student-first; parents told unless switched off | Calls to the HoD |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Student logins, Google/Microsoft sign-in, sign-in help (reset) | HAVE | `0239_sign_in_methods.sql`, `src/app/dashboard/sign-in-help-actions.ts` |
| Parent join by code / QR slip | HAVE | `0511_ct_parent_codes.sql`, `src/app/parent-join` |
| 2-step sign-in (passkey, authenticator, backup codes, admin reset) | HAVE | `0290_two_step_core.sql` |
| Parent sees attendance per course; absence alerts; student-first notices with parent copies | HAVE | `src/app/dashboard/attendance/page.tsx`, `0170_student_first_notices.sql` |
| Go-live checklist for the institution | HAVE | `0800_golive_checklist.sql` |
| Report of students and parents who have never signed in, with a one-click reminder | MISSING | Only a per-person "has not signed in yet" message in sign-in help; access log exists (`0250_access_log.sql`) but no adoption list |

---

## 15. Orientation / induction, clubs fair, anti-ragging

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| Dean of students / academic office | Student induction programme (UGC Deeksharambh): sessions, attendance, feedback | Week 1 to 3 | Schedule, attendance, feedback | Late joiners get a short catch-up | NAAC evidence missing |
| Anti-ragging committee / squad | Collects online anti-ragging undertakings (student and parent, from antiragging.in, every year); squad surprise visits to hostels, canteen, buses; helpline displayed | Week 0 to whole year (most intense in month 1) | Undertaking numbers, squad visit log, complaints | Complaint must be acted on within 24 hours (UGC regulation) | Legal liability for the institution |
| Clubs / student council | Clubs fair; students join clubs; club membership lists | Week 2 to 4 | Club lists | - | - |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Anti-ragging committee and ragging complaint workflow (confidential, 24-hour marker) | HAVE (Desk) | `0353_desk_statutory_workflows.sql` |
| Student raises a grievance (including ragging) from CampusTwin, handled in Desk | HAVE | `0905_student_grievances.sql` |
| Anti-ragging undertaking record per student per year (reference number from antiragging.in), missing list | MISSING | Not found |
| Squad visit log | MISSING | Desk has committees but no visit/inspection log |
| Induction programme with attendance and feedback | PARTIAL | Can be a calendar event; no session attendance or feedback form linked (generic forms exist: `0210_forms.sql`) |
| Clubs and societies, membership, clubs fair | MISSING (owner left out for now) | `eternity-plans/build-later.md` line 27; portfolio lets a student list clubs (`0484_student_portfolio.sql`); TALK forum has a "Clubs & events" space |

---

## 16. First assignment and first class test

| Who | What | When | Data / documents | Decisions and exceptions | If late |
|---|---|---|---|---|---|
| Faculty | Sets assignment with due date, marks, rubric, CO | Week 2 to 3 | Assignment, rubric | Late submission policy (penalty or not accepted) | Rushed CIA marks |
| Student | Submits (file or link) | By due date | Submission | Late joiners get extension; plagiarism | Late mark or zero |
| Faculty | Marks, returns feedback | 1 to 2 weeks later | Marks | Marks count to CIA | - |
| Faculty / exam cell | Announces CIA-1 (class test): date, syllabus portion, duration | Week 3 to 4 (at least a week before) | Notice, seating | Clash with another course's test or fest; students absent on medical grounds: retest rules | Students unprepared; complaints |

**Our product**

| Step | Status | Evidence / what is missing |
|---|---|---|
| Assignments with files, due date, late flag, marks and remarks | HAVE | `0043_homework.sql`, `0233_homework_files.sql` |
| Rubrics mapped to COs | HAVE | `0490_obe_depth.sql` |
| Online class tests (timed, attempts, proctoring, extra time, retakes) | HAVE | `0201_tests.sql`, `0634_acad_test_retake_extra_time.sql` |
| Assessments (class tests) on the calendar for staff; exam timetable with clash check for exams | HAVE | `src/app/dashboard/calendar/page.tsx`, `0106_exam_timetable.sql` |
| Class-test announcement to students with syllabus portion, and clash check across a student's courses for class tests (not only end-sem exams) | PARTIAL | Assessment dates show on staff calendar only (students/parents are excluded in the code); no student-side test clash check |
| Late-submission penalty rule | PARTIAL | `is_late` recorded; no penalty rule |

---

## 17. Where a university campus and a school differ

| Topic | University campus (own departments) | School |
|---|---|---|
| Calendar | University sets it for itself and its affiliated colleges | Board calendar + school calendar; terms not semesters |
| Fees | Same; more PhD/hostel variety | Monthly or quarterly instalments; no fee letters for loans |
| Registration | Full CBCS with open electives across schools, audit courses, prerequisites, waiting lists | None; subjects by class/stream |
| Sections | Often by elective/specialisation, not by roll | Sections by class; house system |
| Timetable | Department timetables, shared central rooms | One school timetable; generator fits well |
| Mentor | Faculty advisor + PhD guide | Class teacher only |
| Hostel | Many hostels, university hostel office, online applications with merit | Boarding schools: allotment by house; parent permission for every pass (we have this) |
| Mess | Many messes, students choose a mess each month (mess change window) | One dining hall, no coupons |
| Portal | Student-first; parents optional | Parent-first; students often have no login below class 9 |
| Anti-ragging | Same rules, bigger squads | Not applicable (bullying policy instead) |

Missing for universities specifically: monthly "mess change" window (choose a mess) and multi-hostel merit allotment.

---

## 18. Procrastination and exception catalogue (month 1)

| Situation | What really happens | What the product should do | Status |
|---|---|---|---|
| Student joins 3 weeks late (counselling round) | Placed in smallest section; billed; registered by office; attendance from joining day; catch-up on assignments | Joiner billing; register during late window; attendance counted from registration; homework extension | Billing HAVE (`0646`); registration HAVE; "joined on" attendance rule PARTIAL; per-student homework extension MISSING |
| Changes section in week 2 | Registrations and timetable switch; old attendance kept | Move with registrations following | HAVE (`0221`) |
| Did not register courses in time | Late window with fine; then office registers | Late fine; office override with reason | HAVE (`0213`, `0470`); auto-reminder MISSING |
| Fee not paid by due date | Late fee; registration "on hold"; hall ticket held; classes NOT stopped | Same, with extensions and sponsor shares exempt | HAVE (`0069`, `0213`, `0642`, `0647`) |
| Chose wrong elective | Changes in add/drop; after that withdraw | Add/drop window, withdraw with W | HAVE (`0470`, `0219`) |
| Timetable clash between two electives | Student told; office decides | Clash warn/block | HAVE (`0470`) |
| Course has no teacher yet | Class not held; "staff to be named" | Visible gap for HoD | PARTIAL |
| Student never logs in | Advisor chases; parent called | Adoption list + reminder | MISSING |
| Parent asks for attendance | Calls HoD | Parent portal per course + alerts | HAVE |
| Student does not confirm hostel offer | Bed should go to waiting list | Offer deadline, auto-lapse, auto-promotion | MISSING |
| Two students swap rooms informally | Warden finds at roll call | Swap request, both consent, one-step swap | PARTIAL |
| Hostel fee late | Warning, late fee; eviction rare | Late fee on hostel bill; warden view of unpaid residents | PARTIAL (late fee generic; no warden unpaid view found) |
| Coupon shared with a friend | Second scan refused; photo check | Single-use QR with photo | MISSING |
| Mess closed for a festival | Coupons void; students told | Closure declared in Operations | MISSING |
| Student loses ID card in week 1 | Reissue for a fee; old card blocked | Revoke + new token + fee | Revoke HAVE (`0089`); fee MISSING |
| Student skips mentor meetings | Mentor notes; parent call | Meeting attendance | MISSING (owner parked mentor records) |

---

## 19. Gaps in our product, ranked

Ranked by how often the gap hurts in month 1 and how much it blocks other steps. "Where" says which product should hold it
under the owner rule.

| Rank | Gap | Where | Why it ranks here |
|---|---|---|---|
| 1 | Hostel applications: window, eligibility, preferences, documents/undertakings, review queue (approve/reject/ask), ranked waiting list per hostel and room type, offer with pay-to-confirm deadline, auto-lapse and auto-promotion when a bed frees | Operations (staff side), CampusTwin (student/parent apply, see position, accept) | Every residential college does this before week 0; today allotment is manual only. Course waiting list (`0470`) is a ready pattern |
| 2 | Digital mess coupons: per-meal coupons held in CampusTwin, unlock at 12 AM, expire end of day, single-use rotating QR with photo, closures/holidays that void coupons, student-bought guest coupons | Operations (setup, closures, scan, counts), CampusTwin (coupon wallet) | Owner asked for this model; today it is ID-card scan only, which allows card sharing and knows nothing about closures |
| 3 | Room types and hostel fee per semester/year with caution deposit on allotment; room inventory at check-in/out with damage charged to deposit | Operations + Finance | Most colleges bill hostel upfront by room type; monthly rent alone does not match |
| 4 | Adoption list: students and parents who have never signed in, with reminders | CampusTwin (advisor sees own section) | Without logins nothing else in month 1 works (registration, notices, fees) |
| 5 | Course plan with planned lecture dates, assessment scheme and COs shown to students on day 1; plan vs. actual lag for HoD | CampusTwin | NAAC/NBA course file; every teacher does it on paper today |
| 6 | Class-test (CIA) announcement to students and parents with portion, and clash check across a student's courses | CampusTwin | Student calendar hides assessments today |
| 7 | Anti-ragging undertaking record per student per year and squad visit log | Desk (committee), CampusTwin (student enters undertaking number) | Legal requirement (UGC 2009 regulations); checked in inspections |
| 8 | Academic calendar as an approved, versioned document with revision notices and working-day count; university calendar inherited by colleges | CampusTwin | Calendar changes are frequent in India and today reach students as loose events |
| 9 | Move office screens out of CampusTwin: fee desk (in progress), hostel allotment/inventory, library desk, gate scan, ID printing, transport riders/conductor | Finance / Operations | Owner rule (7 Dec). Duplicate screens exist in both products |
| 10 | Mentor assignment screen (HoD, bulk) and student sees their mentor | CampusTwin | DB exists, no screen calls `set_student_mentor`. Do not build meeting records: owner left them out |
| 11 | Transport application and change-of-stop request by student/parent | CampusTwin (request), Operations (approve, seat check) | Today office assigns only |
| 12 | Section balancing tool and roll-number rule; student section-change request with HoD approval | CampusTwin | Done by hand each year |
| 13 | Rooms/labs master with capacity, clash and utilisation; "vacant teacher" state in timetable | CampusTwin | Room is free text today |
| 14 | Audit courses; semester-1 elective merit by entrance/class-12 marks | CampusTwin | University campuses need audit; first-year merit has no CGPA |
| 15 | Mutual room swap in one step; warden view of residents with unpaid hostel/mess dues | Operations | Common in month 1 |
| 16 | Vendor mess bill from counts x contract rate into Finance purchase bills | Operations + Finance | Owner left "mess billing" out of the Cyborg list: confirm before building |
| 17 | Induction programme sessions with attendance and feedback | CampusTwin | NAAC evidence; can reuse forms |
| 18 | Small ones: lost ID card reissue fee; book bank; late-submission penalty; per-student homework extension; university "mess change" window | Various | Low frequency |
| - | Clubs and societies | Not now | Owner left out (`build-later.md` line 27) |
