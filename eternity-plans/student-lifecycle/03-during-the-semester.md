# Chapter 3: Living through the semester (week 4 to the last teaching day)

Part of the student lifecycle design document. A student at an Indian private or autonomous college affiliated to a
university (CBCS/NEP, odd/even semesters of about 90 teaching days), from the end of the add/drop period (week 4) to the
last teaching day, when the attendance cut-off is frozen and the exam season (chapter 4) starts. Written 10 Dec 2026
against branch eternity-core. The "Our product" parts were checked by reading code only (no builds, no database).

Status words: **HAVE** (built; one path given as evidence), **PARTIAL** (some of it), **MISSING**, **WRONG PRODUCT**
(built, but on the wrong side of the owner's rule: CampusTwin for students, parents and faculty; office work in Eternity
products), **PARKED** (owner decided not now).

Paths are relative to `D:\Users\singh\downloads\suman-nirmal-minda-school`. `mig/` = `supabase/migrations/`.

Where a **university campus** (own departments, CoE) or a **school** behaves differently, it is noted in a "Differs" line.

---

## 0. The shape of a real semester

| Week | What is actually going on | What students actually do |
|---|---|---|
| 4-5 | Timetable settled, lab batches fixed, mentors allotted, first assignment set. Scholarship portals (NSP, state) open. | Attend most classes. Many bunk the 8:30 and post-lunch slots. Ignore the mentor's first meeting. |
| 6-7 | Class test / CIA-1, first quiz. First fee instalment due (or exam fee for odd sem). First attendance list put on the notice board. | Discover they are at 68% in one subject. Ask friends to "give proxy". Pay fee only after second reminder. |
| 8-9 | **Mid-semester exam** (CIA-2 / sessional / MSE), usually one week, timetable from exam cell. Mid-semester feedback on teachers. Fests begin. | Cram; ask for "portion reduction". Miss classes for fest rehearsals, then ask for OD. |
| 10-12 | Mid-sem marks shown (often late). Second assignment, lab internals, mini-project reviews. PTM for first years (some colleges). Shortage warning letters. | Medical certificates appear. Parents call the HoD. Lab records written overnight, copied from seniors. |
| 13-15 | Syllabus rush, extra classes on Saturdays, CIA-3 / retests for absentees. Internal marks compiled. End-sem feedback and course exit survey. Exam form and exam fee. No-dues (library, hostel, fees). | Panic about 75%. Condonation applications. Last-minute assignment submission, extension requests. Pay fees on the exam-form deadline day. |
| Last day | Attendance cut-off frozen; detention list published; internal marks uploaded to the university / exam cell; hall tickets only for eligible. | Appeals. Parents come to the principal. |

**Differs.** University campus: same rhythm per department; CoE sets common cut-off and internal-marks upload dates
across departments. School: one class teacher marks a daily register, no 75%-per-subject rule (board attendance rule is
75% of the year, enforced loosely), monthly unit tests, PTM after every test cycle, parents are the main audience.

---

## 1. Daily lecture and lab attendance

### 1.1 Real-life steps

| # | Who | What | When | Data / documents | Decisions and exceptions (incl. real behaviour) | Consequence if late |
|---|---|---|---|---|---|---|
| 1.1 | Faculty (course teacher) | Takes attendance in each lecture, tutorial and lab batch | First 5 minutes of every period; labs per batch (B1/B2) | Class list of students **registered for the course** (not the section: electives and open electives mix sections); period, date, part (L/T/P) | Roll call, sheet passed round (proxy-prone), app, QR code on the projector, face/biometric in some private colleges. Many teachers mark at the end of the day or the week from a paper sheet. Proxies: friends answer roll call or sign. | Unmarked lectures make every percentage wrong; HoD chases "attendance not updated" weekly; at the cut-off the data is unusable. |
| 1.2 | Substitute faculty | Marks the lecture they took for an absent colleague | Same period | Substitution order | The substitute often does not have access to the course; marks on paper and hands to the original teacher, who forgets. | Lecture counted as not held or students marked absent. |
| 1.3 | Faculty | Corrects mistakes (student came late, marked wrong batch) | Same day to a few days later | Reason for change | Institutions set an edit window (e.g. 3 days) after which only the HoD/office can change. Teachers "fix" attendance in bulk before the cut-off for favoured students; audit trail matters. | After the window, needs an unlock request; without it the student's figure stays wrong. |
| 1.4 | Student / parent | Asks for a correction ("I was present") | Within the correction window (typically 7-15 days) | Date, period, subject, reason | Common near the cut-off for lectures weeks old; teacher accepts/declines. | Outside the window, refused. |
| 1.5 | Class advisor / HoD | Monitors marking and percentages | Weekly | Per-course %, unmarked lectures, students below 75% | HoD asks for a "shortage list" before CIA and before the cut-off. | Shortage discovered only at hall-ticket time. |
| 1.6 | Academic office / exam cell | Sets the rule: 75% per course (some 65% with condonation band 65-75%), theory and practical separately or together; cut-off date | Start of semester; cut-off date announced about 2 weeks before last day | Attendance policy, cut-off date | Autonomous colleges set their own; affiliated colleges follow the university's regulation. Exam cell freezes figures on the cut-off. | Students argue the rule after the fact. |

**Differs.** School: class teacher marks the day once (morning), gate scan/biometric in some; absences go to parents the
same day by SMS. University: same as college; some have a central biometric that feeds day attendance only.

### 1.2 Our product

| Step | Status | Evidence | Note |
|---|---|---|---|
| Lecture marking per course, section, period, part (L/T/P), lab batch | HAVE | `src/app/dashboard/lectures/actions.ts` (`markLecture`, `markCourseLecture`); `mig/0200_attendance_parts.sql` | Course-wide marking for electives across sections exists. |
| Today's lectures with "marked / not marked" for the teacher | HAVE | `mig/0251_higher_ed_dashboards.sql` (`he_faculty_today`) | Only today. No list of older unmarked lectures for teacher or HoD. |
| Older unmarked lectures report (HoD, office) and reminders | MISSING | – | Real HoD job every week. Needs "lectures in the timetable with no attendance" per teacher, with a nudge. |
| Substitute marks the lecture they took | HAVE | `mig/0635_acad_substitute_warnings_audit.sql` (`app.substitutes_lecture`) | |
| Edit window, change needs reason, change log, unlock request | HAVE | `mig/0131_attendance_lock_holds.sql`; day register `mig/0631_acad_day_attendance_guard.sql` | |
| Student/parent correction request; teacher decides | HAVE | `mig/0200_attendance_parts.sql` (`request_attendance_correction`), parents too `mig/0224_present_request_hostel.sql` | |
| Per-subject minimum, theory/practical together or separate, exam dept lock | HAVE | `mig/0205_attendance_rules_per_subject.sql` | |
| Attendance cut-off date freezes figures | HAVE | `mig/0131_attendance_lock_holds.sql` (lock mode `cutoff`), `mig/0132_attendance_cutoff_view.sql` | |
| QR code / self check-in / face / biometric per lecture | MISSING | – | Only Placement training has rotating QR (`mig/0411_plc_training_tests.sql`); gate scan is day-level (`mig/0110_staff_attendance_and_gate_scan.sql`). |
| Proxy detection (same device, location, impossible patterns) | MISSING | – | Online tests already record device and location (`mig/0209_test_monitoring.sql`); the same idea is not used for attendance. |
| School daily register and same-day absence alert to parents | HAVE | `src/app/dashboard/attendance/actions.ts` (`saveDailyAttendance`) | |

---

## 2. Attendance shortage, leave, OD and condonation

### 2.1 Real-life steps

| # | Who | What | When | Data / documents | Decisions and exceptions | Consequence if late |
|---|---|---|---|---|---|---|
| 2.1 | Class advisor / exam cell | Publishes shortage lists; sends warning letters to student and parent | Monthly, or after CIA-1 and CIA-2; final list 2 weeks before cut-off | Per-course %, minimum, lectures needed to recover | Real behaviour: students ignore the first list, panic at the second. Parents learn only from the letter. | Student cannot recover (not enough lectures left). |
| 2.2 | Student (or parent for minors) | Applies for medical leave | Usually after return, often weeks later and near the cut-off | Medical certificate (doctor/hospital), fitness certificate | Back-dated certificates from "friendly doctors"; class advisor checks; long illness goes to principal. Most colleges count medical leave only for condonation, not as present. | Applied after the cut-off: refused. |
| 2.3 | Student + event coordinator / club / sports / NSS-NCC officer | On-duty (OD) for events, sports, NSS camps, NCC parades, hackathons, inter-college fests, internships during term | Before the event (proper), usually after (reality) | OD letter signed by the coordinator, participation certificate; **a list of students** from the coordinator | OD normally converts absent to present (or "duty"). The coordinator sends one list for 30 students; students add names that never attended; faculty argue that OD in their lab is not allowed. | OD after cut-off: refused; student short. |
| 2.4 | Student | Applies for condonation | After the final shortage list, before cut-off/hall tickets | Application, reason, proof (medical/OD), **condonation fee** (Rs 500-2,000 per course in many universities) | Only within a band (e.g. 65-75%); below the floor = detained ("year back" or repeat the course). Chain: advisor -> HoD -> principal (-> university for affiliated). | No hall ticket for that course (or the whole exam); detention. |
| 2.5 | Exam cell | Final detention list, hall tickets withheld for shortage | At cut-off / before hall tickets | Detention list signed by principal; sent to university for affiliated colleges | Pressure from parents/management to let short students sit; some exams "allow with approval". | Exam season chaos; legal complaints. |

**Differs.** School: no per-subject detention in practice; board requires 75% of the year with principal's discretion
(medical). University: condonation decided by the Dean/CoE, often with a university-wide fee.

### 2.2 Our product

| Step | Status | Evidence | Note |
|---|---|---|---|
| Live % per course and shortage for student, parent, teacher | HAVE | `mig/0123_lecture_attendance.sql` (`course_attendance`) | |
| Weekly in-app shortage warning to student and family | HAVE | `mig/0635_acad_substitute_warnings_audit.sql` (`queue_shortage_warnings`, Mondays) | In-app only; no "lectures you still need" figure; no signed warning letter for the file. |
| "How many lectures can I miss / must I attend" projection | MISSING | – | The single most-asked student question. Easy from scheduled lectures left. |
| Medical leave with certificate; approved leave turns absences into leave | HAVE | `src/app/dashboard/leave/actions.ts` (`applyStudentLeave`, kind `medical`); `mig/0200_attendance_parts.sql` | Colleges/universities only. |
| Back-dating limit (15 days) and exam cut-off block; decided by class teacher or office; cancel for false certificate | HAVE | `mig/0633_acad_student_leave_rules.sql` | |
| OD / "Event or sports" with proof, per student | HAVE | `mig/0200_attendance_parts.sql` (kind `on_duty`, file required) | Student-raised only. |
| OD **list** filed by an event coordinator / NSS / NCC / sports officer for many students | MISSING | – | Real flow is coordinator-driven, with the coordinator certifying attendance. |
| Condonation (relaxation) request with approval chain; floor below which no relaxation; condonation fee | HAVE | `mig/0131_attendance_lock_holds.sql` (`request_relaxation`, `condone_floor`); `mig/0163_condonation_fee_rpc.sql`; screen `src/app/dashboard/relaxations/page.tsx` | |
| Shortage and the exam: withhold / allow / approve per exam | HAVE | `mig/0229_shortage_seating.sql` | |
| Hall-ticket hold for shortage, released when relaxed | HAVE | `mig/0131_attendance_lock_holds.sql` (`current_holds`) | |
| Detention list document (signed PDF, sent to university) | PARTIAL | `mig/0229_shortage_seating.sql` (`exam_short_list`) | List exists; no printable signed detention list for the university. |

---

## 3. Assignments, lab records, quizzes, class tests, internal marks, mid-semester exam

### 3.1 Real-life steps

| # | Who | What | When | Data / documents | Decisions and exceptions | Consequence if late |
|---|---|---|---|---|---|---|
| 3.1 | Faculty | Sets assignments (2-3 per course), with due date and marks | Weeks 4-12 | Question, files, rubric, CO tag | Copied answers common (same PDF passed in WhatsApp). Some use Google Classroom regardless of the ERP. | – |
| 3.2 | Student | Submits | Typically the last night, often after the deadline | File/handwritten copy; late flag | Asks for an extension (illness, fest, "server down"). Teacher grants to one or to all. Duplicates and AI-written work. | Zero or reduced marks; teacher accepts anyway. |
| 3.3 | Faculty | Evaluates, enters marks, returns with remarks | 1-2 weeks after due | Marks, remarks, rubric levels | Teachers delay; evaluate everything in the last week. | Internal marks incomplete at compile time. |
| 3.4 | Student + lab faculty | **Lab record / observation book**: each experiment written, signed weekly; lab internal (viva + record + experiment) | Every lab session; lab internal in weeks 12-14 | Experiment list, record sign-off per experiment, lab internal marks | Students write records overnight before the lab internal, copy from seniors. Faculty sign in bulk. | No lab internal marks; not allowed in practical exam. |
| 3.5 | Faculty | Quizzes and class tests (online or paper) | Weeks 5-13 | Test, marks | Absentees ask for a retest; the teacher gives one at their discretion. | – |
| 3.6 | Exam cell | **Mid-semester exam** (sessional / CIA-2 / MSE): timetable, rooms, invigilators, question papers from faculty | Weeks 8-9 | Timetable, seating, papers, attendance sheets | Students ask for portion reduction and postponement because of fests. Absentees for medical reasons get a re-test. | – |
| 3.7 | Faculty | Enters internal component marks (tests, mid-sem, assignments, lab, attendance marks in some universities) | Within 1-2 weeks of each component; final by the internal-marks deadline | Marks per component per student | **Teachers enter late**; exam cell chases with circulars; some marks entered on the last day in bulk. | Results delayed; affiliated college misses the university upload deadline (fine/penalty). |
| 3.8 | Faculty -> students | Shows marks to students, answer sheets shown in class | 1-2 weeks after the test | Marks published | Students dispute totalling, ask for re-checking of internal answer sheets. | Disputes after compile cannot be fixed. |
| 3.9 | HoD | Verifies and signs off internal marks; moderates outliers | Before the internal-marks deadline | Internal marks statement per course | Marks inflated; HoD asks teacher to "normalise". | Results wait. |
| 3.10 | Exam cell / university | Receives internal marks (autonomous: own system; affiliated: uploads to the university portal) | Cut-off date | Upload file / statement | University portal deadlines are hard. | Penalty; students' results withheld. |

**Differs.** School: periodic tests (PT-1/2/3), half-yearly, notebook and subject enrichment marks (CBSE), report card
per term; principal releases marks to parents. University: department-level CIA, CoE collects.

### 3.2 Our product

| Step | Status | Evidence | Note |
|---|---|---|---|
| Homework/assignments with files, due date, hand-in by student or parent, marks and remarks | HAVE | `mig/0043_homework.sql`; files `mig/0233_homework_files.sql`; screen `src/app/dashboard/homework/actions.ts` | |
| Late submission flagged | HAVE | `mig/0043_homework.sql` (`is_late`) | |
| Extension for one student or all; late-penalty rule; resubmission | MISSING | – | Today a late hand-in is only flagged. |
| Similarity/copy check across submissions (same file, same text) | MISSING | – | Even an exact-file-hash match between classmates would catch most copying. |
| Rubrics for assignments, projects, labs mapped to COs | HAVE | `mig/0490_obe_depth.sql` | |
| Lab record / observation book: experiment list, per-experiment sign-off, lab internal | MISSING | – | Practical attendance per batch exists (`mig/0200_attendance_parts.sql`) but not the record book. |
| Online quizzes and tests (timer, question bank, shuffle, monitoring) | HAVE | `mig/0201_tests.sql`, `mig/0206_test_forms.sql`, `mig/0209_test_monitoring.sql`; screen `src/app/dashboard/tests/page.tsx` | |
| Retest / extra attempt for one student with reason | HAVE | `mig/0634_acad_test_retake_extra_time.sql` | For online tests; paper re-tests are just another assessment. |
| Mid-semester exam timetable creating assessments for each paper | HAVE | `mig/0106_exam_timetable.sql` (exam paper creates `assessment`) ; `src/app/dashboard/exam-timetable` | Seating/invigilation reused from exam cell. |
| CIA scheme: components (tests, mid-sem, assignments), sum/average/best-N, weights | HAVE | `mig/0126_higher_ed_results.sql` (`eval_component`) | |
| Marks entry and release to students (draft until released) | HAVE | `mig/0013_office_marks_and_release.sql`; `src/app/dashboard/marks/actions.ts` (`releaseAssessment`) | |
| HoD sign-off of internal marks before results | HAVE | `mig/0166_scripts_cia_signoff.sql`, `mig/0167_publish_cia_check.sql` | |
| Marks-entry deadlines per component, "marks not entered" list for exam cell/HoD, reminders to late teachers | MISSING | – | Publishing simply skips students with missing marks (`src/app/dashboard/results/actions.ts`). The chasing itself is not supported. |
| Student query on internal marks (re-check request before compile) | MISSING | – | Revaluation exists for end-sem (chapter 4) only. |
| Export of internal marks to the affiliating university | HAVE | `mig/0172_transcripts_affiliation.sql` | |
| Early "slipping" flags from marks | PARTIAL | `mig/0006_slippage_job.sql`, fixed in `mig/0828_slippage_flags_every_school.sql` | Built for school assessments; not combined with lecture attendance and CIA for colleges. |

---

## 4. Teaching progress: lesson plan, syllabus coverage, extra classes, substitutions, workload, faculty leave

### 4.1 Real-life steps

| # | Who | What | When | Data / documents | Decisions and exceptions | Consequence if late |
|---|---|---|---|---|---|---|
| 4.1 | Faculty | Submits a lesson plan: units, topics, planned hours and planned week/date, teaching method, CO | Before week 1 (reality: week 3-4, copied from last year) | Lesson plan template (NAAC/NBA asks for it) | HoD approves without reading. | NAAC/NBA file incomplete. |
| 4.2 | Faculty | Logs each lecture's topic ("course diary" / "work done register") | Every lecture (reality: weekly, from memory) | Topic, date, period, method, materials | Planned vs actual gap appears from week 6. | – |
| 4.3 | HoD / IQAC | Reviews syllabus coverage (% planned vs done) | Monthly; before mid-sem; before last day | Coverage report per course | Slow courses get extra classes; teachers report 100% coverage that was not taught. | Syllabus not finished; students complain; poor results. |
| 4.4 | Faculty / HoD | Schedules **extra classes** (Saturday, evening) and **make-up classes** for holidays | Weeks 10-15 | Notice, room, attendance | Extra classes often not counted in attendance, or counted to "help" students recover %. Students skip them. | – |
| 4.5 | HoD / timetable in-charge | Arranges **substitution** when a teacher is on leave; or swaps periods | Morning of the day; or ahead for planned leave | Substitution register | Free teacher found by phone; the absent teacher should leave a "work plan". Half-day leave also needs cover. | Free period; students leave; lecture lost. |
| 4.6 | Faculty -> HR | Applies for leave (CL, ML, OD for conferences/FDPs, duty leave for exam valuation) | Before; casual leave same morning | Leave form, substitute arrangement | Approval chain HoD -> principal. Exam duty/valuation duty creates OD. | No substitute; salary cut (LOP). |
| 4.7 | HoD / academic office | Computes **faculty workload** (L+T+P hours, lab batches, projects guided) | Start of semester; re-check mid-sem | Workload statement | Unequal loads; guest faculty fill gaps. | NAAC student-teacher ratio data wrong. |

**Differs.** School: teacher diary / lesson plan per week, principal checks notebook; substitution by the timetable
in-charge every morning is a daily routine.

### 4.2 Our product

| Step | Status | Evidence | Note |
|---|---|---|---|
| Syllabus units and topics; lecture log of topics covered; materials | HAVE | `mig/0199_lessons.sql`; `src/app/dashboard/lessons/actions.ts` | |
| Coverage % per course for HoD | HAVE | `mig/0199_lessons.sql` (coverage), department dashboard `mig/0251_higher_ed_dashboards.sql` | |
| Lesson **plan** (planned week/hours per topic) and planned-vs-actual lag | MISSING | – | Topics have no planned date/hours, so "behind schedule" cannot be shown. |
| Extra / make-up class as a scheduled event that students are told about and that counts in attendance | PARTIAL | `src/app/dashboard/lectures/actions.ts` (any date/period can be marked) | Marking works; no scheduling, room, notice, or "extra" label. Abuse risk: extra lectures invented to lift %. |
| Substitution: absent teachers' lessons listed, free teachers suggested, office assigns, substitute told | HAVE | `mig/0111_substitution.sql`; `src/app/dashboard/substitutions/actions.ts` | |
| Half-day leave also needs substitutes; leave read from HR | HAVE | `mig/0672_link_half_day_substitutions.sql`, `mig/0572_link_staff_leave.sql` | |
| Faculty leave (CL/ML/OD) application and approval | HAVE | Eternity HR `apps/hr/src/app/(app)/leave` (`mig/0276_hr_attendance_leave.sql`) | Correct product. |
| Faculty workload incl. parts and lab batches | HAVE | `mig/0223_workload_parts.sql`; `src/app/dashboard/workload/page.tsx` | |
| Period swap between two teachers (by agreement) | MISSING | – | Common in colleges; today only substitution through the office. |
| Substitution assigned by "the office" inside CampusTwin | PARTIAL / check | `src/app/dashboard/substitutions/actions.ts` | Academic work (HoD/timetable in-charge) so CampusTwin is right, but it should be the HoD/timetable coordinator, not a generic office role. |

---

## 5. Mentoring, counselling and at-risk students

### 5.1 Real-life steps

| # | Who | What | When | Data / documents | Decisions and exceptions | Consequence if late |
|---|---|---|---|---|---|---|
| 5.1 | HoD | Allots mentors (1 faculty per 15-25 students), usually for all years | Week 1-4 | Mentor-mentee list | Mentor changes when faculty leave. | NAAC asks the ratio. |
| 5.2 | Mentor | Mentoring meetings (group monthly, one-to-one when needed) | Monthly; after each CIA | Mentoring register / diary: attendance, marks, issues, action, signatures | Real: meetings held once, register filled before NAAC visit. Students skip. | No record; at-risk students missed. |
| 5.3 | Mentor / advisor | Identifies at-risk students: low attendance, low CIA, backlogs, fee dues, behaviour, hostel issues | After CIA-1 and mid-sem | Combined view | Calls parents; refers to counsellor; remedial classes. | Student drops out or fails. |
| 5.4 | Faculty | Remedial / bridge classes for slow learners; advanced learners programme | Weeks 8-14 | List of slow/advanced learners, remedial attendance | NAAC 2.2.1 asks exactly this ("assesses learning levels and organises special programmes"). | NAAC metric weak. |
| 5.5 | Counsellor | Personal counselling (confidential), referrals | On demand | Confidential notes; referral | Stigma: students avoid; mentor refers. Confidentiality matters (not visible to faculty). | – |

**Differs.** School: class teacher is the mentor; slippage noticed from tests; counsellor mandated by CBSE.

### 5.2 Our product

| Step | Status | Evidence | Note |
|---|---|---|---|
| Mentor allotment (else class teacher/advisor) | HAVE | `mig/0251_higher_ed_dashboards.sql` (`student_mentor`) | |
| Mentor's list with attendance, backlogs, CGPA, dues, last note | HAVE | `mig/0251_higher_ed_dashboards.sql` (`he_mentees`) | Attendance is semester-wide, not per course; no CIA marks. |
| Mentoring notes | HAVE | `mig/0251_higher_ed_dashboards.sql` (`add_mentee_note`) | Free text only. |
| Mentoring **meetings** (scheduled, attendance, minutes, actions, student acknowledgement) | MISSING | – | This is the NAAC "mentoring register". |
| At-risk flag combining attendance, internal marks, backlogs, dues; follow-up workflow | PARTIAL | `mig/0251_higher_ed_dashboards.sql`; school slippage `mig/0828_slippage_flags_every_school.sql` | Data shown; no flag, no follow-up status. |
| Slow/advanced learner identification and remedial classes record | MISSING | – | NAAC 2.2.1. |
| Counsellor workspace (confidential sessions, referrals) | PARKED | memory "counsellor workspace idea" | Ragging/harassment go to Desk confidential committees (section 8). |

---

## 6. Parent communication and notices

### 6.1 Real-life steps

| # | Who | What | When | Data / documents | Decisions and exceptions | Consequence if late |
|---|---|---|---|---|---|---|
| 6.1 | Academic office / HoD / faculty | Notices: timetable changes, test dates, holidays, events, fee deadlines, scholarship windows | Continuous | Notice board, WhatsApp groups (real primary channel), ERP | Students ignore notices, then claim they were not told. Class representatives forward on WhatsApp. | Missed deadlines; disputes. |
| 6.2 | College -> parents | Attendance and marks letters; phone calls by mentor; SMS on absence (some) | After CIA; monthly | Letters | College parents are less involved; students (adults) object to parents being told. Many colleges still send attendance/marks to parents of UG students. | Parents surprised at detention. |
| 6.3 | College | **PTM / parents' meet** | Once a semester for first years, or for at-risk only | Invitation, slot, minutes | Rare in colleges; common in engineering/private colleges for first years. | – |
| 6.4 | Student | Course announcements and doubts | Continuous | Course board | – | – |

### 6.2 Our product

| Step | Status | Evidence | Note |
|---|---|---|---|
| Notices to students first, parents too unless turned off (colleges) | HAVE | `mig/0170_student_first_notices.sql`; `src/app/dashboard/announcements/actions.ts` | |
| Course announcements, pinned resources, digest settings | HAVE | `mig/0228_course_announce_digest.sql` | |
| Course discussion/doubts board | HAVE | `mig/0227_course_board.sql` | |
| "Must acknowledge" notices with read list (who has not read) | MISSING | – | `notification.read_at` exists (`mig/0091_notifications.sql`) but no per-notice read report or acknowledgement; this is what settles "I was not told". |
| PTM on the calendar; parents' meeting slot sign-up via Forms | PARTIAL | `src/app/dashboard/calendar/actions.ts` (kind `ptm`); `mig/0210_forms.sql` | No meeting minutes/attendance per parent. |
| Attendance/marks letter to parents (printable) | MISSING | – | Some colleges still post these; in-app notices cover most. |

---

## 7. Fees during the semester: instalments, late fees, partial payment, scholarships, defaulters

### 7.1 Real-life steps

| # | Who | What | When | Data / documents | Decisions and exceptions | Consequence if late |
|---|---|---|---|---|---|---|
| 7.1 | Accounts | Raises the instalment demand (2nd instalment, hostel/mess, transport, exam fee) | Week 4-8 | Fee demand, due date | – | – |
| 7.2 | Accounts | Reminders (SMS/WhatsApp/email) to student and parent | Before due, on due, weekly after | Dues list | Students ignore; parents claim not received. | – |
| 7.3 | Student / parent | Pays (online, bank, counter), often partially | **Real: on the exam-form deadline day** | Receipt | Partial payments ("half now, rest after harvest/salary"); cheque bounces; payment pending at the gateway. | Late fee per day/week; name in defaulter list. |
| 7.4 | Accounts / principal | Fee extension (promissory note / undertaking) | On request | Extension letter with date | Principal grants extension case-by-case; management pressure. | – |
| 7.5 | Accounts | Late fee | After grace days | Late fee rule (per day, per week, capped) | Waiver on request for genuine cases (maker-checker). | – |
| 7.6 | Scholarship cell | Government scholarships (NSP central, state post-matric SC/ST/OBC/minority, EWS): student applies on the portal; **institute verifies** online by deadline; state releases (often DBT to student, sometimes to institution) months later | Portal window Aug-Nov (odd sem); institute verification 2-4 weeks after | Aadhaar-seeded bank, income/caste certificates, bonafide, fee receipt | Institutes often waive collection of the expected amount ("freeship"); if the government rejects, the student owes it again. Students miss the portal deadline; cell verifies late. | Student loses the year's scholarship; college carries unpaid dues. |
| 7.7 | Scholarship cell / management | Institute scholarships (merit, sports, need) and sponsors (trust, alumni, company) | Semester | Scheme rules, award letter | Adjusted against fees. | – |
| 7.8 | Accounts / exam cell | **Defaulter actions**: list to HoDs, hold exam form/hall ticket/results, no-dues block, library/hostel suspension in some | Before exam form deadline | Defaulter list | Colleges are told (UGC/AICTE) not to withhold certificates for fee disputes; holding hall tickets for dues is common but contested. Management makes exceptions. | Student cannot register for exam. |

**Differs.** School: monthly/quarterly fees, parents always the payer, late fee common, no hall-ticket holds for board
exams (cannot legally), RTE students fee-free. University: same as college, more online.

### 7.2 Our product

Owner rule: the fee **office** work moves to Eternity Finance (plan: `eternity-plans/fee-merge-plan.md`); families keep the
fee pages in CampusTwin.

| Step | Status | Evidence | Note |
|---|---|---|---|
| Instalments, concessions, raise an instalment | HAVE | `mig/0066_fees_instalments_concessions.sql` | Office side is in CampusTwin today: **WRONG PRODUCT until the fee merge**. |
| Late fee rule, nightly, skips extensions, pending bank payments, leavers | HAVE | `mig/0069_fees_late_transport_finance.sql`, `mig/0642_fee_late_reminders_sync.sql` | |
| Waivers and large late-fee waivers need approval | HAVE | `mig/0641_fee_bill_guards_waivers.sql` | |
| Reminders to parent and (colleges) student | HAVE | `mig/0647_fee_sponsor_student_reminders.sql` | |
| Partial payment; one payment across several bills | HAVE | `mig/0801_fee_pay_several_bills.sql` | |
| Pay online (7 gateways) | HAVE | `src/app/dashboard/fees/pay` | |
| Fee extension request with approval chain (student/parent can apply) | HAVE | `mig/0131_attendance_lock_holds.sql` (relaxation kind fee extension) | |
| Hall-ticket/results hold for overdue fees (institution's choice); released on payment | HAVE | `mig/0131_attendance_lock_holds.sql` (`overdue_fees`, `current_holds`) | |
| Exam registration with exam fee | HAVE | `mig/0217_exam_registration.sql` | |
| Defaulter list with ageing | HAVE | Eternity Finance `mig/0330_fin_fee_reports.sql`; `apps/finance/src/app/(app)/fees` | Correct product. |
| Government share of the bill (NSP/state) not asked from the student until the sponsor pays or rejects | HAVE | `mig/0647_fee_sponsor_student_reminders.sql` | |
| Scholarship schemes, applications, awards, NSP/state portal id and status trail, payouts | HAVE | `mig/0846_scholarships.sql`; Finance `apps/finance/src/app/(app)/scholarships`; student side `src/app/dashboard/scholarships/page.tsx` | |
| Institute verification deadline tracker for NSP/state (who still needs verifying before the portal closes) | PARTIAL | `mig/0846_scholarships.sql` (`scholarship_govt` status) | Status exists; no portal deadline/reminder to the cell or to students who have not applied. |
| Fee counter, receipts, day close in CampusTwin | WRONG PRODUCT | `src/app/dashboard/fees/actions.ts`; plan `eternity-plans/fee-merge-plan.md` | Known; merge planned (G1-G15). |

---

## 8. Grievances, ragging, discipline

### 8.1 Real-life steps

| # | Who | What | When | Data / documents | Decisions and exceptions | Consequence if late |
|---|---|---|---|---|---|---|
| 8.1 | Student / parent | Raises a grievance: academic (marks, attendance, teacher), administrative (fees, certificates), hostel, transport, harassment | Any time | Complaint, proof | UGC (Redressal of Grievances of Students) Regulations 2023: Student Grievance Redressal Committee (SGRC), time limits, ombudsperson at university level. Most students complain on WhatsApp/to the HoD informally. | Escalation to university/UGC portal; NAAC weak. |
| 8.2 | Anti-ragging committee and squad | Ragging complaints (anonymous allowed, helpline 1800-180-5522), surprise checks, affidavits (from admission) | Any time; squad visits peak in first semester | Complaint, inquiry report, FIR where needed | Confidential; quick action required by UGC regulations. | Legal liability for the institution. |
| 8.3 | Discipline committee / proctor / Dean of students | Discipline cases: misconduct, malpractice in internal tests, damage, substance use, fights | Any time | Incident report, show-cause notice, hearing, decision, appeal | Fine, suspension, debarment; parents called. | – |
| 8.4 | Internal Committee (POSH), SC/ST cell, women's cell | Statutory cells | Any time | Confidential | – | – |

### 8.2 Our product

| Step | Status | Evidence | Note |
|---|---|---|---|
| Student/parent grievance raised in CampusTwin, routed to the cell (HoD for colleges), moved up on stage deadline (SGRC, Dean, Registrar, Ombudsperson) | HAVE | `mig/0905_student_grievances.sql`; `src/app/dashboard/grievances/page.tsx` | Handled in Eternity Desk: correct product. |
| Anti-ragging, ICC, SC/ST cell as confidential committees with workflows and timelines | HAVE | `mig/0353_desk_statutory_workflows.sql`, `mig/0354_desk_confidential_rls.sql` | |
| Hostel complaint screen points ragging/harassment to the confidential grievance route | HAVE | `src/components/hostel/family-complaints.tsx` | |
| Discipline incident register (principal / class teacher) | HAVE | `src/app/dashboard/discipline/actions.ts` | School-shaped (class teacher records). |
| College discipline **case** (show-cause, hearing, committee decision, penalty, appeal) | PARTIAL | Desk committees `mig/0353_desk_statutory_workflows.sql` | No ready-made discipline-committee workflow; penalties (fine, suspension) do not reach attendance/fees/exams. Malpractice debar does reach exams: `mig/0632_acad_debar_and_result_holds.sql`. |
| Hostel discipline notes | HAVE | Eternity Operations `mig/0315_ops_hostel.sql` | |

---

## 9. Hostel life, mess and transport

### 9.1 Real-life steps

| # | Who | What | When | Data / documents | Decisions and exceptions | Consequence if late |
|---|---|---|---|---|---|---|
| 9.1 | Hosteller (+ parent consent for minors/girls' hostels) | Outpass (day outing) / home pass (night away) | Before leaving | Pass, parent OK (by call or app), return time | Students leave without pass; parents' consent faked; late returns. | Disciplinary note; parent called. |
| 9.2 | Warden / security | Records out and in at the gate; late-return list | Daily | Gate register | – | – |
| 9.3 | Warden | Night roll call | Every night (9-10 pm) | Room-wise roll | Students on pass marked away; absentees' parents called. | Safety incident unnoticed. |
| 9.4 | Hosteller | Room change request; complaints (electrical, water, Wi-Fi, roommate) | Any time | Request | Room change only with warden approval; repairs slow. | – |
| 9.5 | Hosteller / mess | Mess skip/leave, mess rebate for long absence (home leave > N days), sick meals | Before cut-off time | Mess leave form | Rebate only if leave intimated in advance and above minimum days. | No rebate. |
| 9.6 | Student | Transport: change route/stop, add or cancel bus mid-semester; bus pass | Any time; often after moving PG | Request, fee change | Pro-rata fee; seat availability. | Rides without pass. |

**Differs.** School hostels: parent must approve every home pass; visitors list strictly. University: several hostels,
block wardens; chief warden.

### 9.2 Our product

| Step | Status | Evidence | Note |
|---|---|---|---|
| Out/home passes asked by student or family; warden approves; left/returned recorded; late-return flags; family told | HAVE | `mig/0202_hostel_library.sql`, `mig/0224_present_request_hostel.sql`; `src/app/dashboard/hostel/page.tsx` | |
| Parent OK required for school students' home passes; 2-hour late alert to family and warden | HAVE | `mig/0650_ops_hostel_rules.sql` | |
| Night roll call with pass-holders filled in; families of absentees told | HAVE | `mig/0202_hostel_library.sql` | |
| Complaints and room-change requests from student/family | HAVE | `src/app/dashboard/hostel/family-actions.ts` (`raiseComplaint`) -> Ops `mig/0315_ops_hostel.sql` | |
| Mess skip, sick meals, rebate rules for passes | HAVE | `src/app/dashboard/hostel/family-actions.ts` (`skipMeal`, `askSickMeals`); `mig/0316_ops_mess.sql` | |
| Warden/hostel desk work in Eternity Operations | HAVE | `mig/0430_ops_campustwin_access.sql` (staff sent to Ops) | Correct product. |
| Bus pass, rider allotment (Ops transport desk) | HAVE | `apps/ops/src/app/(app)/transport/riders`; `mig/0317_ops_transport.sql` | |
| Student asks for a route/stop change or to start/stop the bus; pro-rata fee | PARTIAL | generic "My requests" to Desk `mig/0590_link_desk_requests.sql` | No structured transport request; fee change is manual. |

---

## 10. Library, clubs, events, sports, NSS/NCC, MOOCs, internships

### 10.1 Real-life steps

| # | Who | What | When | Data / documents | Decisions and exceptions | Consequence if late |
|---|---|---|---|---|---|---|
| 10.1 | Student / librarian | Borrow, renew, return; reserve; fines for late return; lost book | Continuous; return rush before no-dues | Loan record, fine | Students keep books all semester; fines waived on request; library no-dues before exams. | Fine; no-dues blocks hall ticket/results in some colleges. |
| 10.2 | Club coordinators (faculty) + student office bearers | Clubs and societies: membership, events, budgets, attendance, reports | Weekly; events peak weeks 6-12 | Event proposal, approval, budget, attendance, report with photos (NAAC needs these) | Event reports written months later for NAAC. | NAAC 3.6/5.3 evidence missing. |
| 10.3 | Event coordinator | College fests, technical symposia, inter-college competitions | Weeks 6-12 | OD lists, participation certificates | Many ODs; disputes with faculty. | – |
| 10.4 | Physical director | Sports: trials, teams, inter-college/university tournaments, practice ODs | Through semester | Team lists, results, certificates | Sports quota students need ODs and attendance relief. | – |
| 10.5 | NSS programme officer / NCC ANO | NSS: 120 hours/year + special camp (7 days); NCC parades, camps, B/C certificates; under NEP these give credits | Weekly; camps in vacations or term | Hours register, camp attendance, certificates | ODs for camps; credits through the university. | Credit not recorded. |
| 10.6 | Student + MOOC coordinator | SWAYAM/NPTEL courses for credit (up to 40% under UGC); exam at NTA/NPTEL centre; certificate submitted for credit transfer | Enrol at semester start, exam at end | Enrolment, certificate, credit mapping | Students enrol and abandon; certificates arrive after results. | Credit transfer next semester. |
| 10.7 | Student + placement/training cell + department | Internships during semester (some programmes), part-time internships, industrial visits | Variable | NOC/permission from HoD, offer letter, attendance relief/OD, completion certificate, credits | Students take internships that clash with classes and ask for OD. | Short attendance; credit not given. |

### 10.2 Our product

| Step | Status | Evidence | Note |
|---|---|---|---|
| Library: loans, renew, return, holds, fines (skip holidays), lost book, unpaid fine blocks new loans, no-dues | HAVE | `mig/0318_ops_library.sql`, `mig/0651_ops_library_transport.sql`; OPAC `mig/0847_library_opac.sql`; student view `src/app/dashboard/library/page.tsx` | Librarian work in Operations: correct. |
| Clubs/societies: membership, office bearers, event proposals and reports, budgets | MISSING | – | Only the student's own portfolio item "activities and clubs" (`mig/0484_student_portfolio.sql`) and calendar kind `activity`. |
| Events: registration, participation list, certificates, OD from the participation list | MISSING | – | Forms can do sign-ups (`mig/0210_forms.sql`); nothing links to attendance or certificates. |
| Sports: teams, tournaments, achievements | MISSING | – | Portfolio item only. |
| NSS / NCC: enrolment, hours register, camps, certificates, credits | MISSING | – | No trace in code. Needed for NEP credits and NAAC 3.6. |
| MOOC/SWAYAM credit transfer, 40% warning | HAVE | `mig/0637_acad_naac_mooc_convocation_holds.sql` (`external_credit`); `src/app/dashboard/courses/cbcs-actions.ts` | |
| Internships: records, stipend, mentor, completion, PPO | HAVE | Eternity Placement `mig/0408_plc_offers_ppo_internships.sql` | |
| Internship during semester: HoD permission/NOC, attendance relief, academic credit link | MISSING | – | Placement record does not reach CampusTwin attendance or credits. |
| Student portfolio with "verified by the institution" | HAVE | `mig/0484_student_portfolio.sql` | Good evidence base for clubs/sports until those are built. |

---

## 11. Feedback, course exit survey, IQAC

### 11.1 Real-life steps

| # | Who | What | When | Data / documents | Decisions and exceptions | Consequence if late |
|---|---|---|---|---|---|---|
| 11.1 | IQAC | Student feedback on **teachers and teaching** (per course, per teacher), anonymous, Likert questions | Mid-semester (week 8) and end of semester (week 14) | Questionnaire; response rate; per-teacher score | Students fill it in 2 minutes with all 5s or all 1s; colleges force it before hall-ticket download. Results go to HoD and principal; teacher sees own scores, not who. | NAAC 1.4 and 2.7 evidence missing; no "action taken report". |
| 11.2 | IQAC | Feedback on curriculum (students, teachers, alumni, employers) and the **action taken report** | Annually | Analysis, ATR published on website | NAAC 1.4.1/1.4.2 requires it. | NAAC score drop. |
| 11.3 | Faculty / IQAC | **Course exit survey** (CO-wise self-rating) for CO attainment (indirect) | Last week | CO survey | Combined with direct attainment from marks. | OBE/NBA file incomplete. |
| 11.4 | IQAC | Student Satisfaction Survey (NAAC SSS) | Once per cycle | NAAC portal | NAAC sends it; college reminds students. | – |

### 11.2 Our product

| Step | Status | Evidence | Note |
|---|---|---|---|
| Course exit survey per course, CO-wise; programme exit; alumni and employer surveys; indirect + direct attainment | HAVE | `mig/0491_obe_surveys_attainment.sql`; `src/app/dashboard/outcomes/surveys/page.tsx` | |
| General anonymous surveys to chosen students/parents/staff | HAVE | `mig/0210_forms.sql` | |
| Student feedback **on each teacher per course** (mid and end), anonymous, per-teacher report to HoD/IQAC, teacher's own view, response-rate tracking, optional "fill before hall ticket" gate | PARTIAL | `mig/0210_forms.sql` (generic forms) | Forms go to sections, not to a course's registered students and its teachers; no per-teacher aggregation. Highest-value IQAC gap. |
| Curriculum feedback analysis and action taken report | MISSING | – | NAAC 1.4. |
| `/dashboard/feedback` | – | `src/app/dashboard/feedback/actions.ts` | This is parent-to-class-teacher messages (schools), not teacher feedback. Naming may confuse college users. |

---

## 12. Gaps in our product, ranked

Ranked by how often the real step happens multiplied by the harm when it is missing (and NAAC/NBA weight).

| Rank | Gap | Who feels it | Product | Size | Why this rank |
|---|---|---|---|---|---|
| 1 | **Student feedback on teachers per course** (mid and end semester): anonymous, goes to a course's registered students, per-teacher report for HoD/IQAC, teacher's own scores, response rate, optional gate before hall-ticket download | Students, faculty, HoD, IQAC | CampusTwin (students answer) + IQAC reports in CampusTwin accreditation area | M | Every college runs it twice a semester; NAAC 1.4/2.7; today only generic Forms. |
| 2 | **Unmarked lectures and late marks-entry chasing**: list of timetable lectures with no attendance (teacher, HoD), marks-entry deadline per component, "marks not entered" list and reminders | Faculty, HoD, exam cell | CampusTwin | S-M | Late marking/entry is the most common real failure; it silently corrupts shortage and results. |
| 3 | **"Lectures you can still miss / must attend" projection** on the student and parent attendance view, and in the weekly warning | Students, parents, mentors | CampusTwin | S | Single most-asked student question; reduces end-semester panic and condonation load. |
| 4 | **Bulk OD from event / club / sports / NSS / NCC coordinators** (coordinator files and certifies a list; class faculty see it) | Coordinators, students, faculty | CampusTwin | S-M | Real OD flow is coordinator-led; today each student must upload their own proof. |
| 5 | **Clubs, events, sports, NSS/NCC** (membership, event proposal-approval-report, participation, certificates, NSS hours and camps, credits) | Students, coordinators, IQAC | CampusTwin (students) with event office side possibly in Desk/Ops | L | NEP credits and NAAC 3.6/5.3 depend on it; currently only portfolio items. Decide edition fit (NSS/NCC: college and university; schools have NCC junior wing). |
| 6 | **Mentoring meetings register and at-risk follow-up**: scheduled meetings, attendance, minutes, actions, a computed at-risk flag (course attendance + CIA + backlogs + dues), slow/advanced learner list and remedial classes | Mentors, HoD, IQAC | CampusTwin | M | NAAC 2.2.1 and mentoring ratio; data already in `he_mentees`. |
| 7 | **Lesson plan with planned week/hours** and planned-vs-actual lag; scheduled **extra/make-up classes** (notice, room, label in attendance) | Faculty, HoD, students | CampusTwin | M | NAAC/NBA asks for lesson plans; extra classes are routine in weeks 10-15 and are an attendance-abuse risk if unlabelled. |
| 8 | **Assignment extensions, late penalty and copy detection** (per-student/all extension, penalty rule, identical-file/text match among classmates) | Faculty, students | CampusTwin | S-M | Last-minute and copied submissions are universal. |
| 9 | **Lab record / observation book and lab internal** (experiment list, per-experiment sign-off, viva marks feeding CIA) | Lab faculty, students | CampusTwin | M | Every science/engineering programme; currently only practical attendance and rubrics. |
| 10 | **Fee office work still in CampusTwin** (counter, receipts, day close, raising instalments, late-fee rules) | Accounts | Move to Eternity Finance | L (planned) | WRONG PRODUCT; plan exists in `eternity-plans/fee-merge-plan.md`. |
| 11 | **Notice acknowledgement and read report** ("who has not read the exam-form notice") | Academic office, faculty | CampusTwin | S | Settles "I was not told"; data (`read_at`) half exists. |
| 12 | **QR/self check-in for lectures and proxy signals** (rotating QR, same-device/location checks) | Faculty, students | CampusTwin (+ app) | M | Many private colleges expect it; Placement already has rotating QR; tests already capture device/location. |
| 13 | **Internship during semester**: HoD permission/NOC, attendance relief, credit link from Placement to CampusTwin | Students, HoD, placement cell | Link Placement -> CampusTwin | S-M | NEP internships are credit-bearing; today the two products do not meet here. |
| 14 | **College discipline case workflow** (show-cause, hearing, decision, penalty reaching fees/attendance/exam, appeal), using Desk committees | Discipline committee, Dean of students | Eternity Desk (case) + CampusTwin (student view) | M | Current register is school-shaped. |
| 15 | **Scholarship portal deadlines** (NSP/state window, institute-verification due list, nudges to eligible students who have not applied) | Scholarship cell, students | Eternity Finance + CampusTwin nudge | S | Missing a portal deadline loses a year's money; status tracking already exists. |
| 16 | **Transport change request** (structured: new stop/route/start/stop, pro-rata fee) | Students, transport desk | CampusTwin request -> Operations | S | Today generic Desk request. |
| 17 | **Internal-marks query before compile** (student asks a re-check of an internal test) | Students, faculty | CampusTwin | S | Disputes after compile cannot be fixed. |
| 18 | **Printable detention list and warning letters**, period swap between teachers, curriculum-feedback action taken report | Exam cell, HoD, IQAC | CampusTwin | S each | Smaller paperwork gaps. |
| – | Counsellor workspace | Counsellor | – | – | PARKED by owner. |

### What is already strong (no action)

Lecture attendance with parts, batches, edit window, reason log, cut-off freeze, unlock requests; per-subject rules;
corrections by students and parents; medical/OD leave with proof and back-dating rules; weekly shortage notices;
condonation chain with floor and fee; shortage-at-exam rule; CIA schemes with HoD sign-off and release; online tests
with monitoring and retakes; course board and announcements; substitutions incl. half days from HR; workload;
student grievances routed and escalated through Desk with confidential committees; hostel passes, night roll, late
returns, complaints, room change, mess skip and rebate; library fines and no-dues in Operations; instalments, late fees,
waiver approvals, partial and multi-bill payments, sponsor/government shares, scholarships with NSP status; course exit
surveys and CO attainment; MOOC credit transfer.
