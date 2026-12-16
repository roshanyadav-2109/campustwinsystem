# Tester issue list

Found by the owner while checking the live QA group (Vidyanidhi Education Group (QA), VNU Jaipur campus), 8 Dec 2026.
Owner's decision: **note only, do not fix yet**. Testers will be hired to reproduce, confirm and work through these.
Each item: where it was seen, what happens, what should happen.

## Bugs

### 1. Home tab does not return to Home
- **Where:** CampusTwin, after signing in (seen on VNU Jaipur).
- **What happens:** open any other tab, then click Home. The Home screen does not come back.
- **Expected:** Home always opens the role's home screen, from any tab.

### 2. Students and faculty are asked to name their device
- **Where:** CampusTwin sign-in / second-step set-up (device naming step).
- **What happens:** students and faculty get the "name this device" step.
- **Expected:** students and faculty skip device naming. Only office / admin logins (if anyone) need it. Testers to confirm with the owner which roles, if any, keep it.

### 3. Searching a roll number from the campus office says "You don't have access to this page"
- **Where:** CampusTwin, campus office login (e.g. office@ of VNU Jaipur), global search: type a student's roll / admission number and open the result.
- **What happens:** "You don't have access to this page".
- **Expected:** the office opens that student's page. Check every result type in search lands on a page the searching role can open (no result that leads to a refusal).

### 4. Dropdown options show on a black background
- **Where:** seen on the student's Outside credits form (Platform: SWAYAM / NPTEL / MOOC / Other). Likely every native dropdown in every product.
- **What happens:** the open list shows the unselected options as dark text on a black background; only the highlighted option is readable.
- **Expected:** a balanced, readable list in light mode and dark mode (light background, dark text; clear highlight), the same in every product.

### 5. Required fields must show an asterisk, everywhere
- **Where:** every form in every Eternity product and CampusTwin.
- **What happens:** some required inputs and dropdowns have no asterisk.
- **Expected (owner: strictly):** every input, dropdown, date or file field that must be filled carries an asterisk, without exception. Testers to sweep every form, product by product.

### 6. Changing the section in the black bar (rail) does not open its first tab
- **Where:** products with the black left bar and a secondary bar (CampusTwin console-style shells and the Eternity products).
- **What happens:** clicking another icon in the black bar does not change the screen.
- **Expected:** clicking an icon opens that section on the first tab of its secondary bar.

### 7. TALK should open in a new browser tab
- **Where:** the TALK entry in the bar (colleges and universities).
- **Expected:** TALK opens in a new browser tab, leaving the current screen as it is.

## Feature to plan

### 8. Additional / outside courses (SWAYAM, NPTEL, MOOC): the university's rule, chosen in course registration
Today the student only reports an outside course after finishing it (Outside credits). Keep that, and add a per-institution
**switch** (university / college setting, per programme if the code allows) with three rules:

| Rule | What the student sees in course registration |
|---|---|
| **Choose from the list** | The university prescribes a list of outside courses; the student picks from that list only. |
| **All compulsory** | The university prescribes the courses and every one of them must be done (no choice). |
| **Free choice** | No list from the university; the student may take any outside course. |

- The choice is made **at course registration** (the student registers for the outside course like any other), not only reported after completion.
- After completion the student still reports it (certificate, score) as now: "if extra done, then informing" stays.
- Edition fit: colleges and universities only (schools have no credits).
- Compare first (India: SWAYAM / NPTEL credit-transfer rules under UGC; global equivalents) before building.

## Onboarding walk-through on the Mac (sandbox, 13 Dec 2026), found by Claude
1. New lead: saving takes about 10 s. **Investigated, not reproduced (14 Dec).** The database part of saving a lead measures about 25 ms (create 25, sign-in lookup 10, activity log 1), so it is not the cause; the lead page after it makes three short round trips. The save now logs its own timings in the Worker log (`createLead:`), so the slow step on the live Worker is read from there (the cause is the Worker or the network, not the database).
2. Calculator: it doesn't fill in the lead's student count, so the CSM has to type it again.
3. Prices show paise. ₹631.47 per student and GST ₹6,90,987.6 should round to whole rupees on quotes and invoices.
4. Quote page: every required field shows two red asterisks, and the accept tick shows one twice.
5. Quote page: the address bar shows the contact's email (`?email=`) after "Send me a code". Personal data must not go in URLs.
6. Go-live: the suggested web address is a cut-off name (`aravali-institute-of-technolog`). Suggest a short one.
7. Sandbox: a just-added main admin couldn't sign in through "Any other login". Fixed in 3b80936d.
8. First login of a new main admin: an empty dashboard with no set-up guide. This is the planned first-login set-up guide build.
9. Main admin can't set up their own new institution. Programmes, courses and classes can only be edited by the "office" sign-in role. Go-live makes the contact a Principal, and the new institution has no office login. A position like "Office Superintendent" doesn't give the office role, and office roles also need an official email domain, which isn't set yet. Most set-up checklist steps just say "Ask the office". **Fixed (1005).**
10. The "Get ready to go live" checklist (9 steps) sits inside Settings. It should be the first thing a new main admin sees. **Fixed (1005).**
11. The Settings list shows "IT" four times (the section names are missing).
12. Admission number for a new student is pre-filled as VCSU/2025/… in the 2026-27 year.
13. Student records: a one-click "Left the college" button sits beside Edit on every row.
14. Teacher allotments (Staff) is view-only. Changing them lives under the classes set-up, which is hard to find.
15. Attendance: marking was allowed on a Sunday with no warning. Colleges get day attendance plus a separate lecture-wise page; for colleges the lecture-wise page should be the main one.
16. Marks: the Excel box says "Term 1" in a college. It should say semester.
17. Results (exam department): opens on next semester (Even 2027, 0 students) instead of the current one.
18. Exam cell access: the general office and the head of institution get full exam-cell access, alongside the exam positions (Controller, Deputy, Exam section). For colleges and universities this is probably too wide. Owner to decide. **Fixed (1004).**

## Mac walk-through part 3 (sandbox, 13 Dec 2026): parent, fees, HoD
19. Parent (school) Fees: the child tabs show "Neha Soni" twice. On the home page "Homework due" shows n/a. **Fixed.** One tab per child (duplicate guardian links no longer repeat a child); "Homework due" shows 0 instead of n/a.
20. The test gateway isn't switched on for demo institutions by default, so parents see only "Pay at the office". The office has to add it under Settings → Online payment. The demo seed could switch it on. **Skipped** (demo data).
21. Test payment takes about 15 s to confirm, and the success card's tick icon is blank. **Partly fixed.** The result page asks the gateway again only for a payment that is not settled; the tick no longer depends on its draw animation. The 15 s itself was not reproduced (database side of the payment is a few ms; the rest is the gateway round trips).
22. HoD home is identical to a teacher's home (own mentees). There's no department overview: department attendance, results, faculty, approvals. **Fixed (1012).** HoD, Dean and Programme coordinator homes in colleges and universities now lead with the department overview: approvals, students below the attendance minimum (names), results summary, who teaches what, course attendance and faculty workload. Scoped by position.
23. The side-menu label "My responsibilities" is cut off ("y responsibilitie"). **Fixed.** The black bar says "Duties"; the full words stay in the panel heading.
24. QA demo data: CSE faculty are allotted MBA courses and there are 6 timetable clashes in VNU Jaipur. The data should be fixed so demos look right. **Skipped** (demo data).
25. Sandbox: test-gateway fee payments are never posted to Finance (0581: `skipped: test payment`). This is right on live, but in the demo the CampusTwin → Finance receipt flow can't be shown: Finance still says "Owes you ₹16,800" after the parent paid. In the demo build only, post test payments, clearly marked TEST. **Skipped** (demo).
26. Finance home "Recent activity" shows only credit notes, not the latest receipts. **Fixed.** Recent activity is the latest vouchers by date (receipts included), not by when a batch was posted.

## Mac walk-through part 4 (sandbox, 13 Dec 2026): Operations, Desk, HR
27. Operations: the role line shows three mixed titles for one person ("Operations Head · Principal · Unit staff"). It should show the role that applies in Operations. **Fixed.** The role line shows the Operations post (Warden, Mess Manager...), not the Principal or Unit staff titles.
28. Operations Mess: the Main Mess has 51 members but its "Hostel" column is empty, so it isn't linked to a hostel. **Fixed.** The mess list says "Not linked" and the settings carry a "Serves hostel" choice (or a note when no hostel exists yet).
29. Double asterisks on Ops forms too (coupons "From **", "To **", "Meal **"). Same shared-label bug as on the quote page. **Fixed.** Every product's stylesheet now skips its automatic asterisk when the label writes its own.
30. Desk: certificate requests show "No team", so they aren't routed to a department. Demo requests are all weeks overdue, which looks alarming in demos; demo dates should be recent. **Fixed (1010).** Certificate requests (and the ID / library card / bus pass type) route to the institution's office team; existing types and open requests healed.
31. HR: teachers get "No payslip yet" because the QA HR orgs have no salary structures. QA data should get pay structures and one processed payroll month. **Skipped** (demo data).
32. The "name this computer" step appears for personal teacher/student/HoD logins in every product. Check whether personal logins should skip it (it's meant for shared office computers). **Fixed (1011).** Only office, position and shared logins name the computer; students, parents, teachers, HoD and Dean skip it, in every product.
