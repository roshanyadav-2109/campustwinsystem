# Chapter 4: End-semester exams and results

Part of the student lifecycle design document. A student at an Indian private or autonomous college (CBCS/NEP, semester
system) from "the exam calendar is out" to "my credits are in ABC and I know whether I move up". Written 10 Dec 2026 against
branch eternity-core. The "Our product" part of each step was checked by reading code only (no builds, no database).

Status words: **HAVE** (built; one path given as evidence), **PARTIAL** (some of it), **MISSING**, **WRONG PRODUCT** (built,
but on the wrong side of the owner's rule: CampusTwin for students, parents and faculty; office work in Eternity products),
**DROPPED/PARKED** (owner decided not now).

---

## 0. Three exam systems, and why it matters

The same student journey runs very differently depending on who owns the exam. The product must know which one an
institution is, because it decides which screens the exam cell uses and which they only import into.

| Step | Autonomous college (or deemed/private university) | Affiliated college (university runs the exam) | University's own departments / constituent colleges |
|---|---|---|---|
| Exam calendar | College's academic council approves it | University publishes; college follows | University CoE publishes |
| Exam form | College portal; college collects fee | Student fills the **university portal** (or the college fills it in bulk); fee goes to the university, often via the college | University portal |
| Eligibility (attendance, internal marks) | College decides | College certifies to the university (attendance list, internal marks upload by a deadline) | Department certifies to CoE |
| Hall ticket | College generates | University generates; college downloads, prints, signs and hands over | University generates |
| Question paper | College's own setters and moderators; college Board of Studies panel | University supplies (sealed packets, or now encrypted PDF downloaded an hour before, printed at the centre) | University |
| Exam centre | College itself | College is often a **centre for other colleges' students** too; a university-appointed observer/flying squad visits | University centres |
| Evaluation | College (often in-house or "central valuation" in its own campus); double valuation for PG common | University central valuation camps; college teachers are drafted as evaluators | University |
| Results | College publishes; university only confers the degree | University publishes; college downloads and distributes; college has no say over external marks | University |
| Revaluation | College | University (fee to the university; slow, often 1-3 months) | University |
| Grade card | College prints (with "autonomous" title, university name) | University prints and sends sheets to the college, which hands them out | University |
| ABC/DigiLocker | College uploads (if registered on ABC) | University uploads | University uploads |

**Our product:** PARTIAL. There is no "who runs our exams" setting. An affiliated college can import university results
(`D:\Users\singh\downloads\suman-nirmal-minda-school\src\app\dashboard\returns\actions.ts`, `import_university_results`)
and export internal marks (`supabase/migrations/0172_transcripts_affiliation.sql`), but all the "run your own exam"
screens (question papers, coding, valuation, publish) show regardless. A single setting (own exams / university exams /
mixed: internals here, externals imported) should decide which menu items show and which steps are imports.

---

## 1. Phase A: Before the exam (6-8 weeks before to the night before)

### A1. Exam calendar

| | |
|---|---|
| **Who** | CoE / exam cell drafts; Principal and academic council (autonomous) approve; university (affiliated) publishes |
| **What** | Dates of: last instruction day, internal marks deadline, exam form window (normal, late, super-late), hall ticket release, theory exams, practicals (often before theory), valuation, results, revaluation window, supplementary exams |
| **When** | At the start of the semester (in the academic calendar); exact timetable 3-6 weeks before the first paper |
| **Data / documents** | Academic calendar; exam timetable (paper code, date, session FN/AN, duration); circular with PDF |
| **Decisions & exceptions** | Clash with a festival or a state election (polling booths in colleges) moves papers; a university reschedules after a paper leak; two papers of a student on the same day (backlog + regular) need a clash fix; holidays declared suddenly (rain, bandh) postpone one paper |
| **Consequence if late** | Students cannot plan; teachers rush syllabus; hostel and travel bookings wrong; practical exams squeezed |

**Our product: HAVE.** Exam sessions with papers, clash check, publish, family date sheet:
`src/app/dashboard/exam-timetable/page.tsx` (0106, 0129). HR holiday on an exam day is flagged
(`supabase/migrations/0673_link_holiday_exam_clash.sql`). Common exam copied to all campuses (0193).
PARTIAL for: the windows (form, late form, revaluation) live in separate settings rather than one exam calendar the
student can see; no "postpone a paper" action that tells everyone and moves seats/duties together (editing the date works
but the notice is generic).

### A2. Internal (CIA) marks finalised

| | |
|---|---|
| **Who** | Faculty enter; HoD checks and signs; exam cell locks |
| **What** | Internal tests, assignments, seminar, attendance marks summed per the scheme; displayed to students for objections |
| **When** | Deadline usually 1-2 weeks before theory exams (affiliated: upload to the university portal by its deadline) |
| **Data** | CIA marks per course; signed CIA sheet; objections log |
| **Decisions & exceptions** | **Procrastination:** teachers late with marks (most common delay in Indian colleges); a teacher on leave; student absent for an internal test asks for a re-test; marks "inflated" and the HoD sends them back; some universities require a **minimum internal mark to be eligible for the end-semester exam** |
| **Consequence if late** | Affiliated: university portal closes, college pays a penalty or students show "internal marks not received" (result withheld). Autonomous: results cannot be processed |

**Our product: HAVE** for entry, HoD sign-off and lock: `supabase/migrations/0166_scripts_cia_signoff.sql`,
`0167_publish_cia_check.sql` (publishing waits for sign-off; missing marks never count as zero).
PARTIAL: no automatic reminder to the late teacher or the HoD before the deadline (the exam cell dashboard shows counts
only, `src/app/dashboard/exam-cell/page.tsx`); no student "check your internal marks / raise an objection" window before
lock. MISSING: a "minimum internal marks to sit the end-semester exam" eligibility rule (only an ESE minimum for passing
exists, `ese_min_percent` in 0126).

### A3. Exam form / exam registration (regular, backlog, improvement)

| | |
|---|---|
| **Who** | Student fills; parent often pays; class teacher/HoD verifies; exam cell approves; accounts confirms fee |
| **What** | Student confirms the papers they will write: regular papers of the current semester, backlog (arrear/ATKT) papers of earlier semesters, improvement papers (to raise a passed grade, where allowed) |
| **When** | Window opens 4-6 weeks before exams for 1-2 weeks; then late window with fine (e.g. Rs 100-500), then super-late (Rs 1,000-5,000, principal's approval) |
| **Data** | Exam form (name as in records, photo, signature, register number, APAAR/ABC id, papers list), fee challan/receipt |
| **Decisions & exceptions** | **Procrastination:** many students forget, wake up after the last date and beg for the late window; wrong subject registered (elective changed after registration, or the backlog paper code from an old regulation); a backlog paper whose syllabus changed (old-scheme paper vs equivalent new paper); improvement limited to N papers and only within a set period; a student with too many backlogs not allowed to register for the next semester's papers (ATKT rule) |
| **Consequence if late** | Not registered = no hall ticket = cannot write; one semester lost for that paper. After the university's super-late date, nothing can be done |

**Our product:**
- Regular exam registration with an optional exam fee: **HAVE**, off by default (`supabase/migrations/0217_exam_registration.sql`, `register_for_exam`). Student or parent registers; after the closing date only the office or exam cell can register the latecomer.
- Backlog (supplementary) application for own backlogs, one fee bill, or exam cell registers all: **HAVE** (`0155_supplementary.sql`, `src/app/dashboard/supplementary/page.tsx`); backlog papers can sit with the regular batch (`0217`, `copy_backlog_papers`); repeat papers on the hall ticket (`0230_repeat_papers.sql`).
- Improvement exams (better grade counts): **HAVE** (`0158_exams_batch_a.sql`).
- Late exam form with fine: **HAVE (0960, 10 Dec).** After the closing date an exam can have a late window (fine) and a very late window (bigger fine, approved by the principal or the CoE in the exam cell); the student sees the window and fine, one bill carries exam fee + fine (`ct_raise_bill`), the hall ticket waits for it; the office override stays, now with a reason, logged.
- Wrong subject correction: **PARTIAL.** Exam registration is per student per exam, and papers come from course registration, so the fix is in course registration (office, with a reason). There is no "student asks to correct the exam form" request with a trail.
- Improvement limits (max papers, within N semesters): **MISSING** (not found).
- Old-regulation backlog paper mapped to the new equivalent: PARTIAL (course equivalence exists for transfers and prerequisites, `0221_registration_gaps.sql`; not used to place an old-scheme backlog in a new paper).

### A4. Eligibility checks (attendance, fees, library, internal marks, discipline)

| | |
|---|---|
| **Who** | Exam cell runs the list; class teacher/HoD for attendance; accounts for fees; librarian for library no-dues; principal/discipline committee for debarment |
| **What** | Shortage of attendance (UGC norm 75%; 65-75% may be condoned with medical proof and a fee), fee dues, library books not returned, earlier malpractice debarment |
| **When** | Shortage list 2-3 weeks before exams; no-dues 1 week before hall tickets |
| **Data** | Attendance % per course; fee ledger; library issue register; debar register |
| **Decisions & exceptions** | Some colleges withhold only the short papers ("detained in that course"), some the whole hall ticket; library no-dues is enforced loosely (stamped on a form) or not at all for semester exams |
| **Consequence if late** | Shortage list published after hall tickets causes fights at the door; students blocked the night before |

**Our product:**
- Attendance shortage per subject, three rules per exam (withhold, allow, approve), per-paper debar on the hall ticket: **HAVE** (`supabase/migrations/0229_shortage_seating.sql`, `0698_hall_ticket_per_paper_debar.sql`).
- Fee dues hold (overdue fees, exam fee, supplementary fee) with automatic release on payment or extension: **HAVE** (`prepare_admit_cards` in `0536_schema_exam.sql`; `fee_relaxed`).
- Malpractice debar blocks registration and hall ticket: **HAVE** (`0632_acad_debar_and_result_holds.sql`).
- Library no-dues before the exam: **PARTIAL.** Checked at semester registration (`0213`/`0215`) and at graduation clearance (`0481_graduation_clearance.sql`), not as a hall-ticket condition. The owner put single-window no-dues on the build-later list (#20, `eternity-plans/build-later.md`).
- Internal-marks eligibility: **MISSING** (see A2).

### A5. Condonation of shortage

| | |
|---|---|
| **Who** | Student (or parent) applies with medical certificate / event proof; class teacher, HoD, principal recommend; exam cell or principal decides; accounts collects condonation fee |
| **What** | Shortage between the floor (often 65%) and 75% condoned once or twice in the programme |
| **When** | Before hall tickets; affiliated colleges send the condoned list to the university |
| **Data** | Application, medical certificate, sports/NSS letter, condonation fee receipt |
| **Decisions & exceptions** | Below the floor: no condonation, student repeats the course or semester; condonation limit per programme; **procrastination:** student applies after hall tickets are out, or the HoD signs late |
| **Consequence if late** | Hall ticket stays withheld; the student misses papers |

**Our product: HAVE** for the staff-raised chain, floor, exam-cell direct approval and condonation fee:
`src/app/dashboard/relaxations/page.tsx`, `supabase/migrations/0163_condonation_fee_rpc.sql`. Student-raised medical
and event requests with proof exist for attendance corrections (CampX batch, 0199-0204).
NOTE: the owner decided students cannot ask for relaxation directly (staff raise it). That is a real difference from
most colleges, where the student applies on paper. Keep, but the student screen should say "ask your class teacher".
PARTIAL: no limit on how many times a student can be condoned in the programme.

### A6. Hall ticket / admit card

| | |
|---|---|
| **Who** | Exam cell generates; principal's/CoE's signature (scanned); student downloads; invigilator checks at the door |
| **What** | Card with photo, register number, papers with dates, centre, room/seat (sometimes); withheld cases listed with reason |
| **When** | 3-7 days before the first paper |
| **Data** | Hall ticket PDF with QR; withheld list |
| **Decisions & exceptions** | **The night before:** fee not paid so the hall ticket is blocked; parent pays online at 11 pm and expects it to unlock at once; photo missing or wrong; name spelling wrong; student lost the hall ticket and needs a duplicate on the exam morning; provisional admission at the door with an undertaking |
| **Consequence if late** | Student turned away; complaint to the principal; parents at the college gate |

**Our product: HAVE.** `0129_hall_tickets.sql`, `prepare_admit_cards`, QR door check `verify_admit_card`, room and seat
on the card (0171), release at once on online payment (0104-0108), reason shown to the student and parent but never
printed (`0698`). Duplicate is just a re-download.
PARTIAL: no "provisional entry at the door" record (invigilator lets a student in on an undertaking, exam cell clears it
later); no photo/name correction request from the student before hall tickets.

### A7. Question paper setting, moderation, printing, secrecy

| | |
|---|---|
| **Who** | Board of Studies chair proposes a panel; CoE appoints setters (often external) and moderators; confidential section receives; printing (in-house secure room or press); university for affiliated colleges |
| **What** | 2-3 sets per paper, with scheme of valuation/answer key; moderator checks syllabus coverage and difficulty; CoE picks the set at random; printing and sealed packets per room; or encrypted PDF released 30-60 minutes before the exam |
| **When** | Setting 6-8 weeks before; moderation 3-4 weeks; printing the last week |
| **Data** | Appointment letters, question papers, answer keys, packet counts per room, opening log |
| **Decisions & exceptions** | Setter late (very common); paper out of syllabus (found by students in the hall: grace marks or re-exam); leak (exam cancelled, re-exam); wrong set opened; shortage of printed copies in a room |
| **Consequence if late** | Exam postponed; leak scandal; affiliation/NAAC risk |

**Our product:** setter and moderator per paper, private upload, approve or send back, opening only from a set time
before the start, every opening logged, common paper for all campuses: **HAVE**
(`src/app/dashboard/question-papers/page.tsx`, `supabase/migrations/0193_central_papers_valuation.sql`).
PARTIAL / MISSING: several sets per paper with random selection by the CoE (one file per paper); answer key / scheme of
valuation as a separate file given to evaluators; print counts per room (from seating) for packets; setter deadline
reminders; setter remuneration (exists for invigilators and evaluators, `exam_remuneration` in 0180, not for setters).
Question paper PDF/LaTeX design is on the owner's later list (`docs/campustwin/roadmap.md`).

### A8. Seating plan and invigilation roster

| | |
|---|---|
| **Who** | Exam cell; HoDs give faculty availability; faculty serve as invigilators; relieving squads; chief superintendent |
| **What** | Rooms by rows and benches; students mixed across programmes so neighbours write different papers; one invigilator per 20-30 students plus reliever; separate rooms for scribe/extra-time candidates |
| **When** | 2-3 days before; displayed on notice boards on the exam morning |
| **Data** | Seating chart per room; door list; duty roster; duty swap log |
| **Decisions & exceptions** | Teacher on leave or "too senior" for duty; swaps on the day; last-minute registrations change seating; a room's projector/fans fail |
| **Consequence if late** | Chaos on the morning; students write in the wrong room; duties not covered |

**Our product: HAVE.** `src/app/dashboard/seating/page.tsx` (`generate_seating`, rows and benches with seat labels,
0165, 0180), duties per slot without double booking, leave-aware duties and swaps (`assign_duties`, `swap_duty`,
`duties_on_leave`), rooms for scribes and extra time (0190-0191). Faculty see their duties at
`src/app/dashboard/invigilation/page.tsx`.

---

## 2. Phase B: Exam days

### B1. Exam-day attendance, booklets, late arrivals

| | |
|---|---|
| **Who** | Invigilator; chief superintendent; exam cell; flying squad / university observer |
| **What** | Check hall ticket and ID; sign attendance sheet; record answer booklet serial and additional sheets; late entry allowed up to 30 minutes; no one leaves in the first hour |
| **When** | Every session (FN/AN) |
| **Data** | Attendance sheet (signed), booklet register, absentee statement, room report |
| **Decisions & exceptions** | Student arrives 40 minutes late (refused, or allowed with CoE's word); wrong room; booklet numbers mixed up; absentee with genuine **medical emergency** (no re-exam in most universities: counted as absent, writes in supplementary; some autonomous colleges hold a special exam) |
| **Consequence if late** | Absentee statement not sent: scripts and attendance do not tally at coding; disputes later ("I was present") |

**Our product: HAVE** for attendance, booklet numbers (unique, scanner entry), late arrivals (`mark_exam_attendance`,
`save_booklets`, 0171, 0180, 0190). Absent becomes "Ab" in the result (0126).
Medical (or duty) absence on exam day: **HAVE (0961, 10 Dec).** The student (parent in schools) sends the proof within N days;
the exam cell gives a special exam, or the next supplementary free (no fee, counted as the first attempt), or declines with a reason.
Rules per institution (on/off, days, outcomes, max a semester, duty).

### B2. Malpractice / unfair means (UFM)

| | |
|---|---|
| **Who** | Invigilator books the case (seizes material, takes the student's statement); chief superintendent signs; flying squad; **UFM committee** (principal/CoE chairs, senior faculty) hears the student and parent; CoE/academic council applies the penalty from the university's punishment table |
| **What** | Copying, chits, phone, impersonation, writing on the hall ticket, misbehaviour |
| **When** | Booked on the day; committee meets within 2-4 weeks, before results |
| **Data** | UFM report, seized material, student statement, committee minutes, decision letter |
| **Decisions & exceptions** | Penalty grades: warning, cancel that paper, cancel all papers of the session, debar for 1-3 semesters, police for impersonation; the student may appeal; result of that paper is withheld until decided |
| **Consequence if late** | Result stays "withheld" for months; student cannot register for the next exam; legal notice |

**Our product: PARTIAL.** Invigilator reports, CoE decides with warning / cancel paper / cancel all / debar, results
held while open, family told (`supabase/migrations/0171_exam_dept_review.sql`, `decide_incident` in `0536_schema_exam.sql`,
debar until a date in `0632`). MISSING: student's statement and hearing date; committee members and minutes (the CoE
decides alone); evidence upload (photo of chits); appeal; a fixed punishment table per institution.

### B3. Scribe, extra time, PwD and other accommodations

| | |
|---|---|
| **Who** | Student applies with a disability certificate (UDID) or medical letter; exam cell approves; scribe arranged (one class lower, different discipline) |
| **What** | Scribe, 20 minutes extra per hour (central guidelines for PwD), ground-floor room, larger font paper, reader |
| **When** | With the exam form; temporary cases (fractured hand) a day or two before |
| **Data** | Certificate, scribe's ID and undertaking |
| **Decisions & exceptions** | Temporary disability on the exam morning; scribe absent |
| **Consequence if late** | Student cannot write; grievance under the RPwD Act |

**Our product: HAVE** for scribe and extra time per candidate and separate rooms (`supabase/migrations/0180_exam_extras.sql`,
`exam_accommodation_guard`). PARTIAL: no student request with certificate upload; the exam cell enters it.

### B4. Practical / viva exams

| | |
|---|---|
| **Who** | Internal and external examiner (external appointed by CoE/university); lab staff |
| **What** | Batches by roll number; marks entered jointly on the day |
| **When** | Usually 1-2 weeks before theory |
| **Decisions & exceptions** | External examiner does not turn up; student absent in their batch and asks to join another batch |

**Our product: PARTIAL.** Practical papers exist as exam papers with theory/practical parts and lab batches (0106, CampX
batch). MISSING: appointing an external examiner per practical and the joint marks sheet signed by both.

---

## 3. Phase C: Evaluation and result processing

### C1. Script coding (dummy/fictitious numbers)

| | |
|---|---|
| **Who** | Confidential section (secrecy section) |
| **What** | Tear off the cover with the register number; stamp a code; bundle by paper; decoding key kept locked |
| **When** | Same day or next day after each paper |
| **Data** | Coding register, bundles, decoding key |
| **Decisions & exceptions** | Booklets with extra sheets lost; absentee booklets in the bundle |

**Our product: HAVE.** `src/app/dashboard/scripts/page.tsx`, `supabase/migrations/0166_scripts_cia_signoff.sql`
(`generate_scripts`, evaluators see codes only, `decode_scripts`).

### C2. Evaluation (central valuation, double valuation, OSM)

| | |
|---|---|
| **Who** | Evaluators (faculty, often from other colleges), chief examiner per paper, scrutinisers who re-add totals |
| **What** | Central valuation camp: evaluators mark bundles in a hall, 25-40 scripts a day; chief examiner re-checks a sample; scrutinisers check totals; PG and some UG: **double valuation** (two evaluators; if they differ by more than 15%, a third); some universities use **on-screen marking (OSM)** of scanned scripts |
| **When** | Starts 2-5 days after the paper; 2-3 weeks |
| **Data** | Mark sheets per bundle (by code), totals, chief examiner sample report, evaluator attendance, remuneration bills |
| **Decisions & exceptions** | **Procrastination:** evaluators skip camp days, bundles pile up; external evaluators boycott over remuneration; a teacher marks too strictly or leniently (chief examiner moderates); a script lost |
| **Consequence if late** | Results delayed by weeks; placement offers and higher-study admissions of final-year students at risk |

**Our product:**
- Allot scripts to evaluators, marks by code, central valuation across campuses preferring another campus: **HAVE** (`allot_evaluators`, `central_valuation`, `supabase/migrations/0193_central_papers_valuation.sql`).
- Scrutiny / totals check and chief examiner sample check: **MISSING.**
- Double valuation: **DROPPED** by the owner (`docs/campustwin/roadmap.md`, "no double valuation").
- OSM: **PARKED** (`eternity-plans/build-later.md` #1; storage location for scans is the owner's call).
- Evaluator progress (scripts unmarked per paper): HAVE on the exam cell dashboard (`script_progress`). No reminder to a slow evaluator.
- Exam pay: **MOVED TO HR (0934, owner 10 Dec).** CampusTwin keeps a duty statement (invigilation by role, scripts evaluated, papers set and moderated; no money) and the CoE sends it to HR once the last paper is over (link `campustwin_hr_exam_pay`, off by default). HR sets rates per duty, approves (not one's own pay) and pays with the next payroll run (EXAM_PAY one-time earning) or as a separate payout; Finance posts through "Payroll into Finance". Teachers see "Exam duties and pay" in HR. External examiners (non-employees) still MISSING.

### C3. Moderation of marks and result processing

| | |
|---|---|
| **Who** | CoE; result passing board / board of examiners (principal, CoE, HoDs, external member); exam cell computer section |
| **What** | Decode; combine CIA + ESE by the scheme; minimum ESE marks and aggregate to pass; grace marks (e.g. up to 5 marks in one paper or 1% of total); statistical moderation where a paper's results are abnormal (board decides to add marks to all); grade per course (UGC 10-point: O, A+, A, B+, B, C, P, F, Ab); SGPA = sum(credits x grade points) / credits registered; CGPA over all semesters; credits earned; classes (first class with distinction etc.) |
| **When** | After decoding; result board meets 3-6 weeks after the last paper |
| **Data** | Tabulation register, result analysis (pass % by paper and teacher), board minutes, grace register |
| **Decisions & exceptions** | Board adds moderation marks to a paper with a 20% pass rate; a student fails by 1 mark (grace); internal marks missing for one section; a result of a UFM student kept "RL" (result later) |
| **Consequence if late** | Delayed results; NAAC criterion 2.5 (time to declare results) scored lower |

**Our product:**
- Evaluation schemes, CIA + ESE, pass rules, UGC grades, SGPA/CGPA, credits earned, backlogs, missing marks never zero: **HAVE** (`supabase/migrations/0126_higher_ed_results.sql`, `0128_publish_results_setbased.sql`).
- Grace marks per course and per semester, smallest shortfalls first, recorded on the course: **HAVE** (`0158_exams_batch_a.sql`).
- Rank list, CGPA-to-percentage: **HAVE** (`rank_list`, 0158).
- **Statistical moderation by the board (add N marks to a whole paper): MISSING.**
- **Result board approval before publishing** (a recorded approval or minutes): **MISSING.** Only the examinations head publishes (`app.can_publish_results`), with HoD sign-off of CIA before it.
- Result analysis (pass % per paper and per teacher): PARTIAL (class/section comparison and statistics exist, `statistics_for`, `class_comparison`; no paper-wise pass analysis report for the board).

### C4. Result publication and grade card

| | |
|---|---|
| **Who** | CoE publishes; students and parents view; exam cell prints grade cards; principal/CoE signs |
| **What** | Online result (register number + DOB); grade card per semester; withheld cases (RL/RW) with reason; consolidated marksheet at the end |
| **When** | Autonomous: 30-45 days after the last paper (UGC expects within 30); affiliated: university, often 60-90 days |
| **Data** | Grade card with QR, result PDF, withheld list |
| **Decisions & exceptions** | **Delayed results** (students already in the next semester); result server crashes on result day; a published result found wrong (re-issue with a reason); result withheld for fees, UFM, attendance; parent of a college student not told |
| **Consequence if late** | Students miss higher-study and job deadlines; RTI requests; complaints to the university or UGC |

**Our product: HAVE.** Publish frozen, revise with a reason keeping old rows, held results with reason told to the student
(`0130_results_review.sql`, `0632`, `0830_withhold_result_semester_name.sql`), grade card PDF with QR
(`verify_grade_card`), consolidated marksheet and supplementary memo (0158), student and parent view
(`src/app/dashboard/results/page.tsx`), student-first notifications (0170). Result-day load: marks served from files in R2
(`supabase/migrations/0836_result_files.sql`).
PARTIAL: classification wording (First class with distinction, etc.) per university rules not confirmed; affiliated
college grade card is the university's, our grade card should be switched off there (no setting, see section 0).

---

## 4. Phase D: After results

### D1. Revaluation, retotalling, photocopy

| | |
|---|---|
| **Who** | Student applies and pays; accounts; CoE allots to a different evaluator; result committee decides |
| **What** | Photocopy of the script first (student checks it), then revaluation or retotalling; revised marks replace the old if they change by more than a threshold (often 5-10%); in some universities the higher of two, or third valuation if the difference is large; fee refunded if marks increase by a set amount (some universities) |
| **When** | Window 7-15 days after results; outcome expected in 2-4 weeks, often takes 1-3 months |
| **Data** | Application, fee receipt, photocopy PDF, revaluation mark sheet, revised grade card |
| **Decisions & exceptions** | **Revaluation outcome after the next semester has started**: student already registered for that paper as a backlog and paid the fee; student was not promoted because of that paper; revaluation of a supplementary result; student misses the window |
| **Consequence if late** | Student writes a supplementary they did not need, or loses a year under ATKT rules |

**Our product: HAVE** for the core: request with window and fees (revaluation, retotalling, photocopy), decided by the
CoE, revisions kept, results re-applied, family told; a pass on revaluation withdraws the pending supplementary
registration (`src/app/dashboard/revaluation/page.tsx`, `request_revaluation` / `decide_revaluation` in
`0536_schema_exam.sql`, photocopy fee `0182_photocopy_fee.sql`, private photocopy scans `0180`).
PARTIAL / MISSING:
- Revaluation only for the first attempt (refused for supplementary results). Most universities allow it for supplementary results too. **WRONG RULE for many institutions; make it a setting.**
- The CoE types the revised marks; there is no allotment of the script to a second evaluator (the person who should revalue) and no "change only if the difference is above X%" rule.
- Fee refund on a changed result: MISSING.
- Supplementary fee refund/credit when a pass on revaluation withdraws the registration: check (withdraw_supp cancels the unpaid bill; a paid one is not refunded automatically).
- Promotion decided before a revaluation outcome is not re-checked (no promotion rules engine, see D3).

### D2. Supplementary / backlog exams

| | |
|---|---|
| **Who** | Student registers and pays; exam cell; evaluators |
| **What** | Special supplementary for final-year students (quick, so they graduate on time); otherwise backlog papers written with the next regular exam of that semester (odd with odd, even with even); internal marks carried forward (or a re-test of internals for students whose CIA was too low); grade capped in some universities (max grade B or "grade point capped") |
| **When** | 1-2 months after results (special), or with the next regular exams |
| **Decisions & exceptions** | Student forgets to register for backlogs again; syllabus changed; course discontinued (equivalent paper); maximum duration (N + 2 years) reached, admission lapses |
| **Consequence if late** | Backlogs pile up; degree delayed; maximum duration runs out |

**Our product: HAVE.** `src/app/dashboard/supplementary/page.tsx`, `0155_supplementary.sql`, `0217_exam_registration.sql`
(all semesters at once, backlog candidates with the regular batch), grade cap and internal marks carried forward,
supplementary results import for affiliated colleges (AB/WH, 0180), backlog classes (re-attending,
`src/app/dashboard/lectures/backlog/page.tsx`, 0220). MISSING: maximum duration of the programme (N + 2 years) check and
warning; CIA re-test for backlog students.

### D3. Promotion, detention, ATKT, year-back, academic probation

| | |
|---|---|
| **Who** | Exam cell computes eligibility; HoD/principal approve; office moves students; student and parent told |
| **What** | Rules differ by university: e.g. promoted to the next year if credits earned >= X or backlogs <= N (ATKT: "allowed to keep terms"); otherwise **year-back** (detained, repeats the year with juniors); NEP multiple exit (certificate after year 1, diploma after year 2) if the student leaves; some private universities put a student with CGPA < 5 on **academic probation** (reduced credit load, mentor meetings), then dismissal |
| **When** | After odd + even results of a year (before the next year's registration) |
| **Data** | Promotion list, detained list, letters to parents |
| **Decisions & exceptions** | Results or revaluation still pending when the next year starts: provisional promotion; principal's discretionary promotion; detained student wants to leave with an exit certificate |
| **Consequence if late** | Student attends classes of the wrong year for weeks; then is moved back |

**Our product: PARTIAL.** The promotion console moves students section by section and marks those kept back
(`src/app/dashboard/promotion/page.tsx`); final years go to graduation with a degree audit (`0481`, `app.degree_audit_rows`).
MISSING: **a promotion rule per programme (minimum credits / maximum backlogs) that proposes promote / ATKT / year-back
automatically**, provisional promotion pending results, academic probation, NEP exit certificate/diploma at year 1/2.

### D4. Results to the university (affiliated colleges) and credits to ABC / DigiLocker

| | |
|---|---|
| **Who** | Exam cell; university; ABC (Academic Bank of Credits, via APAAR id); DigiLocker / NAD |
| **What** | Affiliated: send internal marks, attendance and exam form data to the university; import results back. Autonomous: send results to the university for degree conferment; upload awards (grade cards, degrees) to NAD/DigiLocker; upload credits to ABC per student by APAAR id |
| **When** | Internal marks before university exams; ABC/NAD after each result (UGC expects every semester) |
| **Decisions & exceptions** | APAAR id missing for many students (the most common real blocker); name mismatch between ABC and college records; DigiLocker upload rejected |
| **Consequence if late** | Student's credits invisible for transfers and multiple-entry/exit; NAAC/NIRF points lost; UGC notices |

**Our product:**
- Internal marks CSV export and university results import by register number with a change record: **HAVE** (`supabase/migrations/0172_transcripts_affiliation.sql`, `src/app/dashboard/returns/actions.ts`).
- APAAR id per student (unique per institution): **HAVE** (`0076_apaar_unique_per_institution.sql`).
- ABC credit list CSV (results + approved MOOC credits): **HAVE** (`abc_credit_export` in `0470_cbcs_registration.sql`), generic layout, no direct upload.
- Missing-APAAR report before upload: PARTIAL (not seen as its own check).
- **DigiLocker / NAD upload of grade cards and degrees: MISSING** (nothing found).

### D5. Transcripts and duplicate marksheets

Covered in a later chapter (graduation), noted here because students ask for them right after results (for jobs, visas).
**Our product: HAVE.** `src/app/dashboard/transcripts/page.tsx` (requests with fee, dues check, QR check, 0172, 0180s).
MISSING: duplicate grade card for a lost original (with FIR/affidavit and fee).

---

## 5. Role summary: who touches what in this chapter

| Role | What they do here | Where they should do it (owner rule) | Where it is today |
|---|---|---|---|
| Student | Exam form, backlog/improvement registration, pay, hall ticket, results, revaluation, photocopy, condonation (via staff) | CampusTwin | CampusTwin (`exam-timetable`, `supplementary`, `results`) |
| Parent | Pays exam fee, sees hall ticket and results (college: optional per institution) | CampusTwin | CampusTwin |
| Faculty | CIA marks, paper setting/moderation, invigilation, evaluation by code | CampusTwin | CampusTwin (`marks`, `question-papers`, `invigilation`, `scripts`) |
| HoD | CIA sign-off, shortage recommendations, duty availability | CampusTwin | CampusTwin |
| Exam cell / CoE | Calendar, registration, eligibility, hall tickets, seating, duties, coding, valuation, results, revaluation, supplementary, returns, ABC | Exam cell is academic administration. It predates the 7 Dec rule; **owner decision**: keep in CampusTwin (recommended: faculty and students are in every step) or move to an Eternity product | CampusTwin (`exam-cell`, `seating`, `scripts`, `results`, `revaluation`, `returns`) |
| Invigilator | Attendance, booklets, late entry, UFM report | CampusTwin | CampusTwin (`invigilation`) |
| Accounts | Exam fee, late fine, condonation fee, revaluation fee, refunds | Eternity Finance (Basic) | Bills in the shared fees tables (fine); **refunds missing** |
| Librarian | No-dues before hall ticket | Eternity Operations (library desk) | Only at semester registration and graduation |
| Principal / UFM committee | Hearing and penalty, discretionary promotion | CampusTwin (decision) | CoE decides alone; no committee |
| HR / Finance | Remuneration of setters, moderators, invigilators, evaluators | Eternity HR (Finance gets the posting) | HAVE (0934); external examiners MISSING |
| University | Calendar, papers, results (affiliated) | External; import/export | Import/export HAVE |
| ABC / DigiLocker | Credits, awards | External; export/upload | ABC CSV HAVE; DigiLocker MISSING |

---

## 6. Real-life behaviour checklist (procrastination and accidents)

| Situation | What really happens | Product today |
|---|---|---|
| Student forgets the exam form | Begs after the last date; principal allows with a fine | Late and very late windows with fines, approval queue (0960) |
| Fee unpaid, hall ticket blocked the night before | Parent pays online at night, expects instant release | HAVE (released at once on payment or extension) |
| Wrong subject registered | Fixed by the exam cell on the exam morning, often by hand | PARTIAL (fix course registration; no request trail) |
| Absent on exam day (medical) | Counted absent; writes in supplementary; some colleges hold a special exam | Request with proof, special exam or free supplementary (0961) |
| Malpractice | Booked, committee hearing, penalty, appeal | PARTIAL (CoE decides alone) |
| Teachers late with internal marks | Exam cell phones the HoD daily | PARTIAL (blocked publish, counts; no reminders) |
| Evaluators late | Bundles pile up, results slip | PARTIAL (progress counts; no reminders) |
| Delayed results | Students already in next semester, provisional promotion | PARTIAL (no provisional promotion) |
| Revaluation after the next semester started | Backlog fee paid in vain; promotion wrong | PARTIAL (supp registration withdrawn; no refund; promotion not re-checked) |
| Out-of-syllabus question found in the hall | Board gives marks to everyone for that question | **MISSING** (no board moderation) |
| Paper leak | Exam cancelled, re-exam date, new paper | PARTIAL (new paper upload possible; no "cancel this sitting and reschedule" flow) |
| APAAR id missing | ABC upload fails for those students | PARTIAL (export only) |

---

## Gaps in our product, ranked

Ranked by how often the gap hurts a real college in a semester and how many people it touches. Items the owner dropped or
parked are listed last and are not proposals.

| Rank | Gap | Status | Why it matters | Suggested product |
|---|---|---|---|---|
| 1 | **"Who runs our exams" setting** (own / university / mixed) that switches screens to imports and hides our grade card where the university issues it | PARTIAL | Most private colleges in India are affiliated; showing them question papers, coding and publish confuses them and risks two different results | CampusTwin |
| 2 | **Promotion rules per programme** (min credits / max backlogs, ATKT, year-back, provisional promotion pending results, re-check after revaluation) | MISSING | Every year, every student; today done by hand section by section | CampusTwin (exam cell + office) |
| 3 | **Late exam form with fine tiers** (late, super-late with principal approval) | MISSING | The most common student procrastination; colleges earn and enforce through the fine | CampusTwin (bill in Finance Basic) |
| 4 | **Medical absence on exam day**: student/parent uploads proof, exam cell decides special exam or free supplementary | MISSING | Several cases every exam; today they become ordinary backlogs | CampusTwin |
| 5 | **Revaluation rules**: allowed for supplementary attempts (setting), second evaluator allotment, change threshold, fee refund when marks change | PARTIAL / WRONG RULE | Revaluation is the most disputed exam service | CampusTwin; refunds in Finance |
| 6 | **Result board**: approval with minutes before publishing, paper-wise moderation (add N marks to all), paper-wise pass analysis | MISSING | Required by autonomous college regulations; out-of-syllabus questions need it | CampusTwin |
| 7 | **UFM committee**: student statement, evidence upload, hearing, committee minutes, appeal, punishment table | PARTIAL | Legal disputes need the record; the CoE alone deciding is not how colleges do it | CampusTwin |
| 8 | **DigiLocker / NAD upload** of grade cards and degrees; missing-APAAR report before ABC upload | MISSING / PARTIAL | UGC requirement every semester; NAAC/NIRF points | CampusTwin (export), external |
| 9 | **Reminders for late internal marks and slow evaluators** (to the teacher, then HoD, then principal) | PARTIAL | The biggest real cause of delayed results | CampusTwin |
| 10 | **Exam remuneration moved out**: duty counts stay, pay goes to HR (extra pay) or Finance (payable); add setter and external-examiner remuneration | DONE 0934 except external examiners | Owner's 7 Dec rule | Eternity HR / Finance |
| 11 | Library no-dues as an optional hall-ticket condition | PARTIAL | Some colleges enforce it before exams; owner's no-dues single window is on build-later #20 | Operations (data), CampusTwin (hold) |
| 12 | Minimum internal marks to sit the end-semester exam; CIA re-test for backlog students | MISSING | Rule in many university regulations | CampusTwin |
| 13 | Question paper extras: several sets with random pick, answer key for evaluators, print counts per room, setter deadline reminders | PARTIAL | Secrecy and evaluation consistency | CampusTwin |
| 14 | Practical exams with an appointed external examiner and a jointly signed marks sheet | MISSING | Every lab course | CampusTwin |
| 15 | Improvement limits (max papers, within N semesters); old-regulation backlog mapped to new paper | MISSING / PARTIAL | Regulation changes every 3-4 years | CampusTwin |
| 16 | Maximum programme duration (N + 2 years) check; academic probation; NEP exit certificate/diploma | MISSING | Less frequent but final | CampusTwin |
| 17 | Student-side requests: name/photo correction before hall tickets, accommodation request with certificate, exam form correction, duplicate grade card | PARTIAL / MISSING | Reduce counter queues | CampusTwin |
| 18 | Provisional entry at the exam door (undertaking) and "cancel this sitting and reschedule" after a leak | MISSING | Rare but chaotic | CampusTwin |
| - | Double valuation | DROPPED by owner | (third valuation rule goes with it) | - |
| - | On-screen marking (OSM) | PARKED, build-later #1 | storage location is the owner's call | - |
