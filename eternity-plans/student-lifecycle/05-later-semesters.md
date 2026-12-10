# Chapter 5: Semester 2 to the final year (the repeating cycle, and what changes over the years)

Written 10 Dec 2026 (read-only check of the code; nothing changed).

**Reference student:** Riya, B.Tech (Computer Science), private autonomous college affiliated to a state university, CBCS under NEP 2020, 4-year UG (honours / honours with research) with exits after year 1 (UG certificate), year 2 (UG diploma) and year 3 (3-year degree). Hosteller, on a state post-matric scholarship plus an education loan. Where a **university campus** or a **school** differs, it is noted in a "Differs" line.

**Our product legend:** HAVE (one path as evidence) / PARTIAL / MISSING / WRONG PRODUCT (owner rule 7 Dec: CampusTwin is for students, parents and faculty; office work goes in Eternity Finance / Operations / Desk / HR; the placement cell is Eternity Placement). "CT" = CampusTwin, migrations are under `supabase/migrations/`.

**Roles:** student, parent, academic office / registrar, HoD, faculty advisor (class teacher / mentor), project guide, placement officer (TPO), companies / recruiters, accounts, scholarship cell, hostel office (warden), student council, exam cell (Controller of Examinations), university (affiliating body).

---

## 0. The shape of one cycle (what repeats every semester)

| # | Phase | Typical timing (odd sem / even sem) | Main roles |
|---|---|---|---|
| 1 | Results of the previous semester published, backlogs known | Jan / Jul | Exam cell, university |
| 2 | Fee demand for the semester or year raised | Jun / Dec | Accounts |
| 3 | Scholarship renewal window (NSP / state portal) | Aug-Nov (once a year) | Scholarship cell, student |
| 4 | Loan disbursement asked from the bank | Jun-Jul / Dec-Jan | Student, parent, accounts |
| 5 | Semester registration (re-registration), electives, backlog courses, MOOC choices | 1-2 weeks before classes | Student, advisor, HoD, office |
| 6 | Add / drop window | First 1-2 weeks of classes | Student, office |
| 7 | Classes, attendance, internal tests (CIA), project reviews | 14-16 weeks | Faculty, project guide |
| 8 | Attendance cut-off, shortage list, condonation | 2 weeks before end-sem | Exam cell, HoD |
| 9 | Exam registration, hall tickets (blocked for dues / shortage / debar) | 1 week before end-sem | Exam cell, accounts |
| 10 | End-semester exams, valuation, results | Nov-Dec / Apr-May | Exam cell, university |
| 11 | Between semesters: summer internship / winter training, supplementary exams | May-Jul / Dec-Jan | Student, TPO, exam cell |
| Yearly | Promotion to next year, hostel renewal, scholarship renewal, council elections, club handover | Jun-Aug | Office, hostel, council |
| Year 3-4 | Placement season, major project, final internship / PPO | Jul (yr 3) to Apr (yr 4) | TPO, recruiters, guide |

---

## 1. Fees every semester or year

| Step | Who | What | When | Data / documents | Decisions & exceptions (incl. procrastination) | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 1.1 Fee structure for the new year | Accounts, management, (fee regulatory committee in some states) | Fix tuition, development, exam, hostel, transport, lab, MOOC/elective fees; per-semester or annual split | Before Jun | Fee committee approval, AFRC/state fee order | Fee hike for later batches only; earlier batches keep their admission-year fee (batch-wise structure) | Wrong demand raised; refunds/ adjustments | HAVE: instalments and heads `0066_fees_instalments_concessions.sql`, lock `fee_structure_lock.sql`. PARTIAL: batch-wise (admission-year) fee freeze not explicit. WRONG PRODUCT (office side still in CT fees pages; move planned in `eternity-plans/fee-merge-plan.md`) |
| 1.2 Fee demand raised | Accounts | Bill per student per semester (or year), with concessions, scholarship shares, hostel rent | 2-4 weeks before semester | Demand note / invoice | Students on scholarship: only the student share is due; sponsor share parked | Students cannot pay on time | HAVE: `raise_instalment()` in `0066_...`; sponsor share `0647_fee_sponsor_student_reminders.sql`; hostel rent from allocation `fee_joiner_hostel_rent.sql` |
| 1.3 Payment window | Student, parent | Pay online / bank / loan disbursement; get receipt | Due date + grace (often 2-3 weeks) | Receipt, bank UTR | Real behaviour: many pay in the last 2 days or after the fine starts; some pay part and promise the rest; some wait for scholarship credit | Late fee per day/week, capped | HAVE: 7 gateways `src/core/payments/*`, pay several bills `fee_pay_several_bills.sql`, late fees `late_fee_guard.sql` / `0642_fee_late_reminders_sync.sql`, reminders also to the student in colleges (0647) |
| 1.4 Fee extension | Student/parent asks; principal / accounts approves | Extension letter, often citing loan or scholarship delay | Before due date (usually after) | Application, loan sanction letter | Approved: no fine until the new date. Repeated asks every semester by the same families | Without it: fine and holds | PARTIAL: staff-raised relaxation exists (`relaxations_staff_only.sql`, `fee_relaxed()` in 0642); a student cannot ask in CT (owner rule 27 Nov); could come via Desk request, not linked to the relaxation |
| 1.5 Defaulter list | Accounts, HoD, advisor | List of unpaid students after the grace; advisors call parents | 2-4 weeks after due | Defaulter report | Repeated defaulters, partial payers | Escalates to holds | HAVE: `fin_fee_reports.sql` (defaulters), CT reads via `ct_fee_read_api.sql` |
| 1.6 Consequences of default | Exam cell, office | No semester registration, no hall ticket, result withheld, no certificates, no graduation clearance; some colleges stop attendance/ID | At registration / hall tickets / results | Hold flags | Relaxation by principal for genuine cases; sponsor share never blocks | Student misses the exam (becomes a backlog) | HAVE: registration block `0213_semester_registration.sql`, hall tickets (`overdue_fees` gate, 0698 per fee-merge-plan), graduation clearance `0481` (`graduation_clearance.sql`) |
| 1.7 Education loan disbursement | Student, parent, bank, accounts | Bank pays the college directly each semester against a demand letter; college confirms receipt | Each semester, after demand | Loan sanction letter, semester demand letter, fee structure, bonafide, previous marksheet | Real: bank needs fresh demand letter every semester; families ask late, bank takes 2-4 weeks, fine accrues | Late fine, registration hold unless extension | PARTIAL: payment mode `loan` and fee letter request/issue `0071_fee_letters_and_loans.sql`; MISSING: loan record (lender, sanctioned total, disbursement schedule per semester, expected amount that suspends fines like the sponsor share). Office issuing the letter is in CT `src/app/dashboard/fees/actions.ts` = WRONG PRODUCT (gap G6 in fee-merge-plan) |
| 1.8 Fee certificate for tax / employer / loan interest | Parent | Tuition-fee certificate (80C), fee paid statement, bank interest certificate is from the bank | Jan-Mar (tax season) | Receipts | Asked in bulk in Feb-Mar | Tax proof submitted late | HAVE: `apps/finance/src/app/print/tuition-certificate/[id]/page.tsx`, CT family download `src/components/fees/fees-downloads.tsx` |

Differs: **School** charges quarterly/monthly, no semester registration hold; **university campus** fees often set centrally per programme for all campuses.

---

## 2. Scholarships (renewal every year)

| Step | Who | What | When | Data / documents | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 2.1 Renewal on NSP / state portal | Student | Renewal application with last year's result, attendance, income certificate (yearly), fee receipt | Aug-Nov | Income cert, marksheet, bonafide, fee receipt, Aadhaar-seeded bank | Real: students forget the portal password, income cert expired, apply on the last day, portal crashes | Scholarship lost for the year | PARTIAL: government tracking (portal, application id, status trail) `0846_scholarships.sql`; student side `src/app/dashboard/scholarships/page.tsx`. MISSING: renewal as a step (carry last year's award, renewal checklist, reminders before the portal closes) — listed as "left out" in `eternity-plans/scholarships.md` |
| 2.2 Institute verification | Scholarship cell, principal (INO) | Verify each online application (L1), forward to district / state (L2) | Within portal window | Portal list, documents | Defective applications sent back; students not reachable | Application auto-rejected | PARTIAL: status trail only, no verification queue with defect reasons |
| 2.3 Eligibility check | Scholarship cell | Min attendance (often 75%), pass in all subjects / promotion, income limit | At renewal and at release | Attendance %, result, backlogs | Real: loss of scholarship due to low attendance or a backlog; student learns only when money does not come | Scholarship stopped; fee becomes student's due | MISSING: no rule linking attendance % / backlogs to scholarship eligibility; no early warning ("your attendance 68%, renewal at risk") |
| 2.4 Sponsor / govt share on the bill | Accounts | Part of fee marked expected from sponsor; no fine on it | At demand | Sanction order | Rejected claim: student owes it again | Student pays twice or is fined wrongly | HAVE: `0647_fee_sponsor_student_reminders.sql` |
| 2.5 Institutional / merit scholarship renewal | Scholarship committee | Renew merit scholarship if CGPA ≥ cut-off and no disciplinary case | After even-semester results | CGPA, discipline record | Borderline CGPA, revaluation pending | Award withdrawn | PARTIAL: schemes, approve/reject, fee credit `0846_scholarships.sql` (Finance); renewal rules (CGPA threshold, auto-shortlist renewals) MISSING |

---

## 3. Semester registration (re-registration), electives, add/drop

| Step | Who | What | When | Data / documents | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 3.1 Open registration | Office / exam cell | Open window, late window with fine | 1-2 weeks before classes | Calendar | Extend for everyone when portal fails | — | HAVE: `0213_semester_registration.sql` (opens, closes, late window with fine); dates change log `0470_cbcs_registration.sql` §4 |
| 3.2 Student registers | Student (or parent) | Confirms semester, core courses added, picks electives, backlog / redo courses, MOOCs | In window | Fee paid, no library dues, no holds | Real: misses the deadline (on vacation, no internet, waiting for fee) → late registration with fine; some come on day 1 of classes | Late fine; after late window: office-only registration with reason; else not on rolls for that semester | HAVE: `src/app/dashboard/courses/semester-actions.ts`; holds (fees, library, office hold) in 0213; late fine in 0213 |
| 3.3 Minimum / maximum credits | System, advisor | Slip needs min credits; max credits cap (extra for high CGPA) | At registration | Credit totals | Overload for good CGPA; underload for backlog-heavy | Slip not approved | HAVE: `0216_min_credits.sql`, max credits in `0221_registration_gaps.sql` |
| 3.4 Elective choice | Student | Rank or pick electives per basket | In window | Seat matrix, prerequisites | Real: chosen at the last minute; popular elective full; prerequisites missed; timetable clash | Gets leftover elective | HAVE: preferences `0218_registration_options.sql`, waitlist and clash check `0470_cbcs_registration.sql` §1, §3 |
| 3.5 Elective allotment | Office / exam cell / HoD | Allot by CGPA or first-come; list unallotted | After window | CGPA, preferences, seats | Re-runs until confirmed; manual moves with reason | Students without a course listed | HAVE: allotment by CGPA / ranking `0218`, `0221` §3 |
| 3.6 Open electives across departments | Office, HoDs | One course offered into other programmes' semesters with seat pools | Same | Seat pool per programme | "Must be from another department" rule | — | HAVE: `0470_cbcs_registration.sql` §6 |
| 3.7 Approval of slip | Faculty advisor → HoD (or office) | Check credits, backlogs, prerequisites | 3-5 days | Slip | Prerequisite missing: only office/principal can approve | Not on lecture rosters, no hall ticket | HAVE: approval chain and section board `0213`, `0218` §2 |
| 3.8 Pay to confirm elective | Student | Elective / per-credit fee paid, else provisional | By bill due | Bill | Unpaid seat released, waitlist moves | Loses seat | HAVE: `0470` §5 |
| 3.9 Add / drop, withdraw | Student, office | Change courses in add/drop; withdraw "W" later | Add/drop 1-2 weeks; withdraw by mid-sem | Reason | Core withdraw only by office | After the date only office | HAVE: `0470` §4, `0219_withdraw_and_redo.sql` |
| 3.10 Exam registration | Student, exam cell | Register for end-sem papers (with exam fee), backlog papers | 3-4 weeks before exams | Exam fee | Real: forget to register backlog papers; pay exam fee late | No hall ticket for that paper | HAVE: `exam_registration.sql`, hall ticket per paper debar `hall_ticket_per_paper_debar.sql` |

Differs: **School** has no registration (promotion only). **University campus**: registration may be at the university portal (affiliated colleges upload the list); CT handles registration inside the institution, university upload is via exports.

---

## 4. Course structure over the years (NEP / CBCS)

| Step | Who | What | When | Data / documents | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 4.1 Minor / major choice | Student, HoD | Choose a minor (often from 3rd sem) of 18-20 credits from another discipline; major fixed | Sem 3 registration | Minor baskets, seats | Change of minor once, before sem 4 | Minor not awarded | HAVE (optional per programme, 10 Dec): minor baskets of another department's courses, student applies, HoD or office approves, audit shows minor credits and "with Minor in" on the title (`0956_nep_tracks.sql`, Graduation > NEP options) |
| 4.2 Honours / honours with research | Student, HoD, dean | 4th year: honours (160 credits) or honours with research (CGPA ≥ 7.5 after 6 sems, research project 12 credits) | End of year 3 | CGPA, research guide | Students below 7.5 go to plain honours | Wrong degree title | HAVE (optional per programme, 10 Dec): honours application (optional CGPA gate), honours with research (CGPA after semester N, research project credits, own title) checked by the audit (`0956_nep_tracks.sql`) |
| 4.3 MOOC / SWAYAM / NPTEL credit transfer | Student, MOOC coordinator, office | Register outside course, finish, submit certificate, office approves, credits count (≤40% per semester) | Enrol Jan/Jul; exam Apr/Oct; certificate 1-2 months later | NPTEL e-certificate, score | Real: enrol and never sit the exam; certificate arrives after results; wrong course mapped | Credits missing → backlog or delay of degree | HAVE: `0470` §7, programme rule `0870_outside_course_rule.sql`, 40% warning `0637_acad_naac_mooc_convocation_holds.sql`; ABC credit CSV in 0470 |
| 4.4 Academic Bank of Credits | Office | Upload earned credits to ABC against APAAR id | Each semester after results | APAAR / ABC id | Missing ABC ids | Credits not portable for exit/re-entry | PARTIAL: CSV export (0470) and APAAR id (`apaar_unique_per_institution.sql`); no API push, no per-semester upload tracking |
| 4.5 Backlog courses carried with regular ones | Student, exam cell | Re-register failed course (redo with juniors / separate backlog class / exam only), sit supplementary | Next same-parity semester or supplementary | Attempt count | Clash between backlog lecture and own timetable; max attempts | Course stays as backlog; blocks placement eligibility and degree | HAVE: `0219_withdraw_and_redo.sql`, `0220_backlog_classes.sql`, `supplementary.sql`, `repeat_papers.sql` |

---

## 5. Promotion, year-back, detention, lateral entry, programme change, transfers, breaks, exits

| Step | Who | What | When | Data / documents | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 5.1 Attendance shortage → detention from exam | Exam cell, HoD | Below 75% (65% with condonation) = not allowed to sit the paper | Attendance cut-off | Attendance | Medical condonation with fee; principal discretion | Course becomes backlog ("detained in course") | HAVE: holds `attendance_lock_holds.sql`, condonation fee `condonation_fee_rpc.sql`, per-subject rules `attendance_rules_per_subject.sql` |
| 5.2 Promotion to next year (year-back) | Exam cell, office, university | Promote if credits earned ≥ X or backlogs ≤ N (university rule, e.g. "must clear all year-1 courses before entering year 3") | After even-sem results / supplementary | Credits, backlogs | Provisional promotion pending supplementary; year-back student joins juniors | Student sits in wrong year; later results invalid | PARTIAL: promotion with outcome `retained` (`0020_exams_and_promotion.sql`, page `src/app/dashboard/promotion/page.tsx`); MISSING: the rule engine (credits / backlogs threshold per programme year) — decision is manual per student |
| 5.3 Maximum duration (N+2 years) | Exam cell, university | Degree must finish within e.g. 6 years for a 4-year UG (7 years with breaks under NEP) | Every year | Admission year | Extension by university order | Registration cancelled | MISSING (no max-duration check anywhere) |
| 5.4 Lateral entry into year 2 | Admissions, office | Diploma holders join sem 3; bridge courses; year-1 credits exempt | Aug of year 2 | Diploma marks, migration cert | Prerequisites waived; bridge course compulsory | Degree audit shows them short of credits | PARTIAL: prerequisite waiver mentions lateral entry (`0221_registration_gaps.sql` §2); Placement keeps a typed diploma term (`0618_link_placement_held_terms.sql`). MISSING: a lateral-entry flag, exempted credits in degree audit (`0480_degree_audit.sql` has no exemption: lateral entrants will look short of total credits = likely WRONG result), bridge courses |
| 5.5 Branch / programme change | Student applies; office, HoD, principal; university approval | Change after year 1 on merit (CGPA) into vacant seats | After year-1 results, before sem 3 | CGPA rank, vacancy list | Fee difference; NBA/AICTE intake limits | Missed round = no change | PARTIAL: moving a student's section to another programme cleans registrations (`0221_registration_gaps.sql` §5); MISSING: application round, merit list, vacancy check, fee difference, roll number change |
| 5.6 Inter-campus transfer (same university) | Central office | Move student, keep grades, CGPA, login | Usually between years | No-dues | Course mapping by code | — | HAVE: `university_pack.sql`, `0175_transfer_review.sql`, UI `src/app/dashboard/university/page.tsx` |
| 5.7 Inter-college / inter-university transfer | Student, both principals, university | Migration out / admission in with credit equivalence | Between years | Migration cert, transcript, NOC | Credits not matching | Year loss | PARTIAL: migration certificate kind `0623_certificate_kinds.sql`, course equivalence and waivers (`0221`); no incoming credit-transfer record that counts in CGPA / degree audit |
| 5.8 Break of study / re-admission | Student applies; office, principal, university | Leave for medical / financial reasons, rejoin with a later batch | Any time; rejoin at start of a year | Medical cert, re-admission fee | Real: student simply stops coming, then wants to come back a year later | Struck off for long absence | PARTIAL: leave / return / suspend actions and statuses `0620_student_status_foundation.sql` (`student_return`), long absence flag `0622_leaving_conditions.sql`; MISSING: break-of-study application with approval, re-admission fee, which batch/scheme they rejoin, max-duration clock |
| 5.9 NEP exit with certificate / diploma | Student applies; exam cell, university | Exit after year 1 (UG certificate, needs 4-credit vocational/summer internship), year 2 (UG diploma), year 3 (degree) | End of an even semester | Credits earned, ABC | Most colleges have not operationalised it; rare but asked | Student leaves with only a TC | HAVE (optional per programme, 10 Dec): exit award per year (credits, exit course), student asks, office approves (dues checked), award record written, student off the rolls (`0956_nep_tracks.sql`). Certificate document: later, through the certificate flow |
| 5.10 Re-entry after exit | Student, office | Re-enter within 3 years (or as per university) into the next year, credits via ABC | Start of year | Exit certificate, ABC credits | Scheme changed meanwhile | — | HAVE (10 Dec): re-admit into the next year within the programme's re-entry years and before the time limit; results carry; credits from another institution come in as a transfer (`0956`, `0940`) |
| 5.11 Studies over with backlogs | Exam cell | Final-year student with backlogs stays "completed, pending" and sits supplementaries | After final results | Backlogs | Placement offers withheld until cleared | Offer revoked | HAVE: status `completed_pending` (`0620`), passed-out students sit supplementaries (`0220` §3) |

Differs: **School**: detention only at class level (RTE no-detention rule up to class 8 relaxed in many states), TC on leaving; no credits, no exits.

---

## 6. Internships, industrial training, projects, research

| Step | Who | What | When | Data / documents | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 6.1 Summer internship (after year 2 / 3) | Student, TPO / internship coordinator, company | Find internship; college gives NOC / permission letter; company letter; report + certificate after | Apr-Jul | Offer letter, NOC, completion cert, report | Real: students look for internships in May, ask NOC the day before joining; fake certificates | No credit; degree audit condition unmet | PARTIAL: Placement records internships (`0408_plc_offers_ppo_internships.sql`, `apps/placement/src/app/(app)/office/internships/page.tsx`); MISSING: NOC/permission letter request, internship as a credit course with evaluation in CT |
| 6.2 Semester-long internship (year 4) | Student, HoD, guide, company | Replace a semester's courses with an internship; online courses for theory | Sem 7 or 8 | MoU, mentor | Attendance counted from company | Credits missing | MISSING: no "internship semester" (courses replaced, attendance from company, mentor marks) |
| 6.3 Industrial training (diploma / B.Tech) | Student, training coordinator | 4-6 weeks training, viva | Summer | Training report | Same as 6.1 | Backlog in training course | PARTIAL: degree audit "extra condition" tick (`0480_degree_audit.sql`); course kind `project`/`sec` can hold the viva marks |
| 6.4 Project guide allotment | HoD, project coordinator | Groups of 3-4 formed; guide allotted by preference / load | Start of sem 6 (mini) and sem 7 (major) | Group list, topic, guide load | Real: groups formed at the last minute; everyone wants the same guide; free-riders | Late start, weak project | MISSING: no project groups, topic register, guide allotment or guide load |
| 6.5 Project reviews | Guide, review panel | Review 0 (topic), 1, 2, final viva with external | Through the semester | Rubric marks, report, plagiarism report | Missed review: retake with penalty | Low internal marks; backlog | PARTIAL: project as a course (`higher_ed_structure.sql` kind `project`), rubrics `0490` (`src/components/accreditation/rubrics.tsx`), CIA tests; MISSING: review schedule per group, panel marks per member, plagiarism report field |
| 6.6 Research papers / publications | Student, guide | Conference / journal paper, patent | Year 3-4 | DOI, certificate | Predatory journals | — | HAVE (student self-entry, staff verify): portfolio section "Publications" `0484` (`src/components/portfolio/portfolio-view.tsx`) |

---

## 7. Placement journey (Eternity Placement)

| Step | Who | What | When | Data / documents | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 7.1 Registration with placement cell | Student, TPO | Register, consent, undertaking, profile and resume; verified academics | Start of year 3 (internships) / year 4 (jobs) | Marksheets, resume | Real: register late, wrong CGPA typed, refuse to sign undertaking | Missed early drives | HAVE: link CT → Placement `0573_link_placement_students.sql`, claim record `0402_plc_students_import.sql`, consent `apps/placement/src/app/(app)/s/consent/page.tsx`, flags like "signed undertaking" `0405` |
| 7.2 Eligibility by CGPA / backlogs | System, TPO | Per job: min CGPA, 10th/12th %, active / history backlogs, gaps, branches | Per drive | Verified academics | Head override with reason | — | HAVE: `0405_plc_jobs_eligibility.sql`; results withheld are not sent `0616_link_student_status.sql` |
| 7.3 Training and aptitude tests | TPO, trainers | Aptitude, soft skills, coding, mock tests | Year 3 onwards | Attendance, scores | Real: students skip training; colleges make 75% training attendance a condition | Debar from drives (college policy) | PARTIAL: training, QR attendance, mock tests `0411_plc_training_tests.sql`; MISSING: an eligibility rule "min training attendance %" (only manual flags) |
| 7.4 Company drives | TPO, recruiters | Drive, registration deadline, rounds, slots, results | Jul (yr 3) - Mar (yr 4) | JD, CTC, bond | Real: register for every drive then do not show up; apply after deadline | No-show penalty / debar | HAVE: `0406_plc_drives_rounds_apps.sql` (status `no_show`, deadline closes by itself), recruiter portal `0410`; PARTIAL: no automatic penalty after N no-shows (manual debar by head) |
| 7.5 Offers and one-offer policy | TPO, recruiter, student | Offer recorded, accept by date; dream / super-dream tiers; max offers | Through season | Offer letter | Real: accepting several offers, reneging on one | Blocked from further drives; blacklisting by company | HAVE: `0407_plc_policy_engine.sql` (max_offers, tiers, block_after_reneging), acceptance check `0408` |
| 7.6 Internship → PPO | Company, TPO | Convert internship to pre-placement offer | End of internship | PPO letter | PPO counts as offer | — | HAVE: `plc.convert_ppo` in `0408_plc_offers_ppo_internships.sql` |
| 7.7 Opt-out (higher studies, family business) | Student, coordinator | Opt-out request with reason | Before deadline | GRE/CAT score | Excluded from denominator | — | HAVE: `plc.opt_out_request` in `0407` |
| 7.8 Offer held for backlogs | TPO | Offer valid only if all clear by joining | Joining | Final result | Revoke on fail | — | PARTIAL: status flows from CT (`0616`), revoke is manual |

Differs: **School**: no placement. **University campus**: one placement cell for many campuses, campus filter `campus_filter_more.sql`, students moving campus keep their record (`0664_plc_conditions.sql`).

---

## 8. Student life: clubs, council, hostel, discipline

| Step | Who | What | When | Data / documents | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 8.1 Club membership and leadership | Student, faculty coordinator, dean of students | Join clubs, office bearers chosen each year, events, budget | Aug-Sep | Club roster | Inactive clubs | — | PARTIAL: student self-entered "Activities and clubs" in portfolio (`0484`); MISSING: clubs as entities (members, office bearers, coordinator, events, attendance for OD) |
| 8.2 Student council elections | Dean of students, election officer, students | Nominations (CGPA ≥, no backlogs, attendance ≥ 75% per Lyngdoh), scrutiny, voting, results | Aug-Sep | Nomination form, eligibility | Disqualification for backlogs / discipline | — | MISSING in CT (elections exist only in Alumni `alum_elections_committee_engagement.sql`, wrong audience) |
| 8.3 On-duty (OD) attendance for events / drives | Student, coordinator, HoD | OD for fests, sports, placement drives | During semester | OD letter | Abuse of OD | Shortage | HAVE: on-duty and medical leave with proof (colleges/universities) `0200_attendance_parts.sql` (`app.on_duty`); placement-drive OD not auto-created from a drive check-in (PARTIAL) |
| 8.4 Hostel renewal each year | Student, warden, accounts | Re-apply, pay hostel fee, room retention or new allotment by seniority/CGPA | May-Jul | Application, fee, conduct | Real: pays late and loses the room; wants same roommates | Room given away | MISSING: no yearly hostel application / renewal round; allocation simply continues (`hostel_inventory.sql`, `0315_ops_hostel.sql`) |
| 8.5 Room change | Student, warden | Request, warden decides | Any time | Reason | Roommate conflicts | — | HAVE: request in CT `src/app/dashboard/hostel/family-actions.ts`, handled in Ops `apps/ops/src/app/(app)/hostel/rooms/page.tsx` |
| 8.6 Hostel discipline | Warden | Discipline register, fines | Any time | Incident | Never deleted | — | HAVE: `0315_ops_hostel.sql`, `0650_ops_hostel_rules.sql` |
| 8.7 Discipline cases (academic campus) | Faculty, disciplinary committee, principal | Incident, show-cause, hearing, penalty (fine, suspension, rustication), appeal | Any time | Incident report, reply | Ragging cases go to anti-ragging committee (confidential) | Penalty also blocks scholarship / council / placement | PARTIAL: discipline log `src/app/dashboard/discipline/page.tsx` (0249), suspend action `0620`, confidential committees in Desk (`0905_student_grievances.sql`), placement debar (`0405`); MISSING: show-cause → hearing → order → appeal workflow; penalty not linked to scholarship or council eligibility |
| 8.8 Grievances | Student, parent | Raise, routed to cell, moved up | Any time | — | — | — | HAVE: `0905_student_grievances.sql`, CT page `src/app/dashboard/grievances` |

---

## 9. Mid-course documents

| Step | Who | What | When | Data / documents | Decisions & exceptions | Consequence if late | Our product |
|---|---|---|---|---|---|---|---|
| 9.1 Bonafide certificate | Student asks; office issues | For bank, passport, scholarship, internship, concession pass | Any time, peaks Jul-Sep | Purpose | Same-day need | Bank / visa delay | HAVE: request type in Desk (`desk_tickets_v2.sql` "Certificate or letter request"), issue `0085_certificates.sql` / `src/app/dashboard/students/[id]/certificates/actions.ts`, QR verify `src/app/verify/[token]/page.tsx`. PARTIAL: Desk request and CT issue are not linked (issuing does not close the request). Issuing in CT office = WRONG PRODUCT by the 7 Dec rule (predates it; ask owner) |
| 9.2 Character certificate | Same | For internships, jobs | Year 3-4 | Discipline record | Withheld if case open | — | HAVE: `0085_certificates.sql` (kind `character`); MISSING: check of open discipline case before issue |
| 9.3 Fee certificate / fee structure letter for loan | Parent, student | Per-semester demand letter, fee structure | Each semester | — | — | Loan delayed | HAVE: `0071_fee_letters_and_loans.sql` (higher-ed only); WRONG PRODUCT (office issue in CT; plan G6) |
| 9.4 Scholarship forms (institute attestation) | Scholarship cell | Attest forms, bonafide, fee receipt | Aug-Nov | — | — | Portal deadline missed | PARTIAL: documents are a checklist only (`eternity-plans/scholarships.md`) |
| 9.5 Semester marksheets / transcript copy | Exam cell | Marksheet copy, transcript for internships abroad | Any time | Fee | — | — | HAVE: `transcripts_affiliation.sql`, `src/app/dashboard/transcripts` |

---

## 10. What changes over the years (one view)

| Year | New in this year | Our product |
|---|---|---|
| 1 (sem 2) | First backlogs from sem 1; first supplementary; first elective (AEC/SEC/VAC); first scholarship renewal attempt | HAVE (registration, redo, supplementary) |
| 2 (sem 3-4) | Lateral entrants join; branch change window; minor chosen; summer internship; NEP exit 1 (after year 1) and exit 2 (after year 2) | PARTIAL / MISSING (lateral, branch change, minor, exits) |
| 3 (sem 5-6) | Professional / open electives; MOOC credits; mini project; council posts; placement registration and training; internships; honours-with-research eligibility (CGPA 7.5) | HAVE (electives, MOOC, placement) / MISSING (project groups, research track, council) |
| 4 (sem 7-8) | Major project, semester-long internship, placement season, PPO, degree audit, clearance, convocation | HAVE (placement, degree audit, clearance, convocation) / MISSING (internship semester, project allotment) |

---

## 11. Gaps in our product, ranked

Ranked by how often it hurts a real college every semester, then by how wrong the result is.

| Rank | Gap | Status | Where it belongs | Why it matters |
|---|---|---|---|---|
| 1 | **Lateral entrants are short of credits in the degree audit** (no exempted year-1 credits, no lateral flag, no bridge courses) | MISSING / likely WRONG result | CT (`0480_degree_audit.sql`, admissions) | Every engineering college has 10-20% lateral entry; audit will mark them not eligible to graduate |
| 2 | **Promotion rule engine** (year-back by credits / backlogs per programme year, provisional promotion pending supplementary) and **max duration (N+2 / 7 years)** | PARTIAL / MISSING | CT (exam cell / office) | Year-back is decided every June for hundreds of students; done by hand today |
| 3 | **Scholarship renewal + attendance/backlog eligibility warnings** (carry last year's award, renewal checklist, "attendance 68%: renewal at risk") | MISSING | Finance (admin), CT (student warning) | Losing a scholarship due to low attendance is the most common real failure; families find out too late |
| 4 | **Project groups, topics, guide allotment, review schedule and panel marks** | MISSING | CT (faculty / HoD) | Every UG final year; NBA/NAAC ask for project records |
| 5 | **NEP minor / honours / honours-with-research tracks** (CGPA 7.5 gate, extra credits, degree title per track) | HAVE, optional per programme (`0956`, 10 Dec) | CT | Mandatory structure under NEP 4-year UG |
| 6 | **Education loan record** (lender, sanctioned amount, semester disbursement schedule, expected-from-bank share with no fine, auto demand letter each semester) | PARTIAL | Finance (record), CT (family request) | Loan families are fined every semester for the bank's delay |
| 7 | **Hostel yearly renewal round** (apply, pay, retain / re-allot by seniority) | MISSING | Operations | Happens every summer for every hosteller |
| 8 | **Internship NOC and internship as credit** (summer internship course, semester-long internship replacing courses, mentor marks) | MISSING / PARTIAL | CT (academic), Placement (company side) | NEP makes internships compulsory credits |
| 9 | **NEP exit with certificate/diploma and re-entry** (exit rules per level, exit award documents, re-entry into a later batch with ABC credits) | HAVE, optional per programme (`0956`, 10 Dec); award document through the certificate flow later | CT (exam cell) | Required by UGC; rarely used yet, but asked in demos |
| 10 | **Branch / programme change round** (application, merit list by CGPA, vacancies, fee difference, new roll number) | PARTIAL | CT | Once a year, high stakes, done on paper today |
| 11 | **Break of study / re-admission workflow** (application, approval, re-admission fee, which batch / scheme to join) | PARTIAL | CT (status), Finance (fee) | Return is a single office action today |
| 12 | **Discipline case workflow** (show-cause, hearing, order, appeal; penalty blocks scholarship / council / character certificate) | PARTIAL | Desk (committee), CT (student view) | Legal defensibility of suspensions and rustications |
| 13 | **Clubs and student council elections** (clubs, office bearers, Lyngdoh eligibility, voting) | MISSING | CT (students) | Yearly; NAAC criterion 5 asks for council records |
| 14 | **Placement: training attendance as an eligibility rule; automatic penalty after N no-shows; auto revoke when backlogs not cleared** | PARTIAL | Placement | Students skipping training and no-shows are the TPO's top complaints |
| 15 | **Fee extension asked by the family** (today only staff can raise a relaxation) and **batch-wise fee freeze** | PARTIAL | Finance (approval), CT (ask) | Late payment is the norm; extension requests arrive by WhatsApp/paper |
| 16 | **Certificate request ↔ issue link** (Desk request closes when CT issues; open discipline case check for character certificate) | PARTIAL | Desk + CT | Duplicate work at the registrar desk |
| 17 | **Incoming credit transfer** (other university's credits counted in CGPA / degree audit) and ABC upload tracking | PARTIAL | CT | Transfers and ABC portability |
| 18 | **Office screens still in CampusTwin**: fee demand, fee letters, certificate issue (predate the 7 Dec rule; fee move planned in `eternity-plans/fee-merge-plan.md`) | WRONG PRODUCT | Finance / Desk | Owner rule; ask owner before moving |

**Strong already (no action):** semester registration with holds and late fine, electives by CGPA with waitlists and clash checks, open electives, MOOC credits with 40% rule, backlog redo / backlog classes / supplementary, attendance shortage and condonation, debar holds, inter-campus transfer, sponsor share on bills, tuition certificate, grievances, the full placement cycle (eligibility, drives, one-offer and dream policy, reneging block, PPO, opt-out), room change, hostel discipline register, e-portfolio publications.
