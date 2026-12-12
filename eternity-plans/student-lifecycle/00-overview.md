# A student's life at a college, from first enquiry to alumnus — overview

Written 10 Dec 2026 for the owner. Six chapters follow one student through an Indian college (private / autonomous,
affiliated to a university, CBCS and NEP), with every person involved, what they do and when, what really happens
(late documents, missed deadlines, unpaid fees, backlogs), and whether our products handle each step today.
Product check was done by reading our code (read-only); "HAVE" items cite a file or migration in each chapter.

> **Update 12 Dec 2026 (owner):** the admissions office (enquiries, applications, merit and seats, offers, Meritto connection, public application form and applicant status page) was removed from CampusTwin. Admissions will be a separate Eternity admissions CRM (Version 2, after launch). All admissions tables and data are kept for the CRM to take over; students are still added directly or by import. Items below marked HAVE for admissions describe the code and database as they were; the screens are no longer in CampusTwin.

| Chapter | Covers |
|---|---|
| [01 Enquiry to enrolment](01-enquiry-to-enrolment.md) | ads and fairs, enquiry, counsellor follow-ups, application, merit, offer, seat acceptance, documents, first fee, IDs, orientation |
| [02 First semester start](02-first-semester-start.md) | fee split, course registration, sections, timetable, the first class, mentor, library, hostel allotment, mess coupons, transport, logins |
| [03 During the semester](03-during-the-semester.md) | attendance and 75%, leave and condonation, assignments, internal marks, mentoring, fees and scholarships, grievances, hostel life, feedback |
| [04 Exams and results](04-exams-and-results.md) | exam form, eligibility, hall tickets, seating, malpractice, evaluation, results, revaluation, supplementary, promotion |
| [05 Later semesters](05-later-semesters.md) | fees each semester, electives, minors/honours, MOOCs, backlogs, lateral entry, breaks, NEP exits, internships, projects, placement |
| [06 Graduation and alumni](06-graduation-and-alumni.md) | final project and viva, credit check, no-dues, deposit refund, transcripts, degree, convocation, DigiLocker, TC/migration, alumni |

## The journey on one page

| When | Student | Institution |
|---|---|---|
| Oct–Mar (before) | sees ads, enquires, visits, compares colleges | counsellors follow up, campaigns, fairs |
| Mar–Jul | applies, sits test/interview, gets offer, pays seat fee | merit lists, offers, waiting list, document check |
| Jul–Aug | pays first fee, gets admission no., logins, ID, hostel, bus | enrolment with university, APAAR/ABC, orientation, anti-ragging pledge |
| Aug (week 1–4) | registers courses, first class, first assignment | timetable, sections, mentors, mess coupons start |
| Sep–Nov | attends, submits work, internal tests, pays instalment | attendance rules, internal marks, fee reminders, scholarships, grievances |
| Nov–Dec | exam form, hall ticket, exams | eligibility checks, seating, evaluation, results |
| Jan–Jun (each year) | next semester fees and registration, electives, backlogs | promotion rules, revaluation, supplementary, hostel renewal |
| Years 2–4 | internships, projects, placement drives, offers | placement cell, project reviews, NEP minors/exits |
| Final year | viva, no-dues, convocation, transcripts | credit audit, degree, DigiLocker, alumni onboarding |
| After | asks for transcripts, verifications, mentors juniors | alumni office, NIRF/NAAC tracking |

## Already strong (no action)

Course and semester registration (holds, late fine, electives by CGPA, waitlists, clashes, MOOC credits); lecture
attendance with the 75% rule, leave with proof, condonation; internal marks with HoD sign-off; online tests; exam
registration, hall-ticket holds, seating, coded scripts, grace, SGPA/CGPA, QR grade cards, revaluation, supplementary,
university result import; fees with instalments, concessions, late fees, loans, scholarships, online payment; the full
placement cycle; degree audit, no-dues, convocation, transcripts; alumni with consent, mentoring, giving, NAAC packs;
grievances routed to committees (built 10 Dec).

## Being built now (10 Dec)

Hostel applications with a ranked waiting list and allotment by hostel staff; mess coupons (unlock 12 AM, single-use QR,
holidays, guest coupons, caterer billing); student attendance from eSSL and other machines with named devices; closing
an institution with archive; exam pay moving to HR (queued).

## Everything missing, one ranked list

Ranked by how often it hurts a real college and how wrong the result is today. Chapter numbers in brackets.

| # | Gap | Product |
|---|---|---|
| 1 | **Lateral-entry students come out short of credits** in the degree audit (no exempted year-1 credits, flag or bridge courses) — a wrong result, not just missing (5) | CampusTwin |
| 2 | **Promotion rules** per programme: minimum credits, maximum backlogs, ATKT, year-back, provisional promotion, maximum years to finish (4, 5, 6) | CampusTwin |
| 3 | **"Who runs our exams" setting** (own / university / mixed) so affiliated colleges see only marks export and result import (4) | CampusTwin |
| 4 | **Admissions office needs a home** (Desk or a CRM) and a **counsellor CRM**: call outcomes, reminders, targets, lead merge (1) | owner decision |
| 5 | **College-shaped application**: programme choice, class 12 marks, entrance score, category, document upload; **quota seat matrix** and category merit; **token payment** to accept a seat (1) | admissions |
| 6 | **Student feedback on teachers** per course, mid and end semester, report for HoD and IQAC (3) | CampusTwin |
| 7 | **Scholarship renewal** and warnings that low attendance or a backlog will cost the scholarship; portal deadline reminders (3, 5) | Finance + CampusTwin |
| 8 | **Late exam form fine**, **medical absence on exam day**, revaluation rules (supplementary allowed, second evaluator, refund) (4) | CampusTwin |
| 9 | **Project management**: groups, guide allotment, reviews, report and plagiarism %, external viva (5, 6) | CampusTwin |
| 10 | **NEP structures**: minor / honours / honours-with-research, exit with certificate or diploma and re-entry, ABC credit close (4, 5, 6) | CampusTwin |
| 11 | **DigiLocker / NAD upload** and a **degree certificate register** (printed, collected, posted, duplicates) (4, 6) | CampusTwin |
| 12 | **Chasing late work**: unmarked lectures list, internal-marks deadlines and reminders to teachers, then HoD (3, 4) | CampusTwin |
| 13 | **"Lectures I can still miss"** for students and parents (3) | CampusTwin |
| 14 | **Graduates asking years later**: one route to transcripts, MOI, duplicates, WES; **verification requests** from employers with fee and reply (6) | CampusTwin + Desk |
| 15 | **Result board** approval and paper-wise moderation; **malpractice committee** with statement, hearing and appeal (4) | CampusTwin |
| 16 | **Education loan record** with per-semester disbursement, no fine while the bank pays; family can ask for a fee extension (5) | Finance |
| 17 | **Discipline case workflow** (show-cause, hearing, order, appeal) (3, 5) | Desk + CampusTwin |
| 18 | **Clubs, events, sports, NSS/NCC** with credits, and coordinator-filed duty leave lists; student council elections (3, 5) | CampusTwin |
| 19 | **Course plan with dates and outcomes** shown to students; class-test dates on the student calendar; extra classes (2, 3) | CampusTwin |
| 20 | **Mentor screen** (assign, student sees mentor), mentoring register and at-risk flag (2, 3) | CampusTwin |
| 21 | **Joining tasks**: anti-ragging pledge per student per year, orientation attendance, welcome kit, institution email; **adoption list** of people who never signed in (1, 2) | CampusTwin + Desk |
| 22 | **Name / date-of-birth correction** with proof and a lock before certificates are printed (1, 6) | CampusTwin |
| 23 | **Deposit refund run** at graduation; clearance dues become bills; reminders to graduates who left (6) | Finance + CampusTwin |
| 24 | **Hostel yearly renewal**, room types with upfront fee and deposit (2, 5) | Operations |
| 25 | **Internship as credit** (NOC, semester-long internship, Placement → CampusTwin link) (3, 5) | CampusTwin + Placement |
| 26 | Smaller items: lab record book, assignment extensions and copy check, notice read-receipts, QR lecture check-in, branch change round, break-of-study workflow, transport change request, academic calendar approval, rooms master, audit courses (2–5) | various |

## Office screens still inside CampusTwin (owner rule: office work belongs in Eternity products)

Fee desk and fee letters (move to Finance planned), admissions office (Desk or CRM — owner to decide), hostel allotment
and stock, library desk, gate scanning, ID printing, transport riders (already in Operations — remove the duplicates),
certificate issue and no-dues marking (owner to decide), exam pay (moving to HR, decided 10 Dec).

## Decisions waiting on the owner

1. ~~Admissions office home~~ — decided 10 Dec: a separate Eternity admissions CRM product.
2. Certificate register and no-dues marking: stay in CampusTwin or move to Desk.
3. Which of the ranked gaps to build first (suggested: 1, 2, 3 — they produce wrong results or wrong screens today; then 5, 6, 7).
