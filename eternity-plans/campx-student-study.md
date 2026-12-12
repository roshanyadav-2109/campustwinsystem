# CampX student workspace: study and comparison with CampusTwin (12 Dec 2026)

Source: iilm.campx.in student workspace (IILM University, a B.Tech student, read only). No personal values recorded.
Our side: code read only (src/core/shared-routes.ts, src/lib/nav-linkd.ts, src/app/dashboard/*).

## 1. CampX student menu map

Shell: left rail with institution logo + name, user chip (menu: About CampX, My Profile, Language, Logout), "STUDENT WORKSPACE" label, 25 menu items, a "What's New" button pinned at the bottom (opens a Platform Updates timeline: dated release notes with tags New Feature / Enhancement, attachments such as a user-manual PDF, search + filter). Top bar: breadcrumb + a gradient "Ask Medha AI" button (right-side chat panel: greeting, "ask about courses, attendance, grades, deadlines or fees", attach file, voice, expand). Rail collapses. Every page has a coloured "empty box" illustration for empty states. Several pages show a full-screen "Initializing Workspace" spinner for 5-15 s and some (sports pages by direct URL) stay blank.

| # | Menu item | What it shows / does |
|---|---|---|
| 1 | Digital Notice Board | Social-style feed. Search + Filters (Sort by, Content type). Chips: All, Posts, Announcements, Polls, Urgent Notices, Important Notices. Each card: author avatar + designation, relative time, badge (Important / Urgent / Event), title, rich body with image, "Read more", PDF attachment, reaction row (like, love, smile, idea) + comment count. Right rail: "Upcoming Deadlines" (empty state) and "High Priority" list of urgent notices. Event posts show When / Where. Infinite scroll. |
| 2 | Events | Card grid of events the student organises or is invited to: poster, category tag (Academic), status (Completed), title, date, venue, Offline/Online, level (Departmental), speaker, "attended" count. Pagination 12/page. |
| 3 | My Profile | Six tabs, see section 1a. Big "Save Changes" button top right. |
| 4 | Learning Management | Table of this semester's subjects: Program, Sem No, Subject Name (link), Type (Theory / Theory+Practical / MOOC / Internship), Faculty (all teachers), Credits; search + Filters; horizontal scroll. A subject opens a course workspace (new tab) with its own left menu: Course, Assessments, Resources, Attendance, LTI Content (see 1b). |
| 5 | My Assessments | "Quizzes and assignments from all your courses, soonest first". Search; chips All / To do / Submitted / Results / Missed / Past with counts. Card: subject + type, status pill (Result released), due time, window, attempts used, duration, marks, "View result". Groups: Upcoming / Past. |
| 6 | Certification Courses | "My courses" (admin-registered) with count, "My Certificates" button; courses the student can ask to join; empty state explains the admin team adds you. |
| 7 | Integrated Assignments | Tabs Active / Completed assignments (cross-subject assignments); empty state. |
| 8 | Timetable | "My Timetable", count of scheduled classes, Refresh, Today, prev/next, Month / Week / Day views, click a class for details. |
| 9 | Feedbacks | Table (Title, Description, Start, End, Type = Faculty, Actions = "Give Feedback"); search. Course feedback forms with windows. |
| 10 | Surveys | Table Title, Description, Start, End, Status, Actions; search; empty. |
| 11 | Student Services | Service-request list: Service Name, Request Number, Requested Date, Last Modified, Status, Actions; Filters; "Create New Request" (dialog: pick a service, e.g. Migration Certificate; Create / Cancel); last-updated stamp + Refresh; 20/page. |
| 12 | Course Registrations | "Register for courses in the current semester or view previous registrations". Table: Semester, Batch, Status (Previous), View Details. |
| 13 | Hall Tickets | Student card (photo, ID, admission no, program, batch) + three big buttons: Regular, Supplementary, Internal Exam Hall Ticket. |
| 14 | Discussion Forum | Posts per subject: search, All Subjects filter, sort (Most Recent), "Create Post"; card: title, subject chip, excerpt, author + role chip (Faculty), reply count, date. Faculty post class notices here (online class, quiz, lab exam rules). |
| 15 | Payments | Home with three tiles: Pay Academic Fees (tuition, hostel, transport), Pay Examination Fees (regular and supplementary), Transport Registration (register for bus, pick seats). Footer: Terms, Privacy, About, Contact. OTP verification for payments (release note). |
| 16 | Exam Results | Small card: Select Exam Type, View Type (All Semesters), "Get Result". |
| 17 | OPAC | Library home: greeting, "Search the catalogue", tiles Issued / Holds / Fines, panels Currently issued, Previously issued, Holds and reservations, Dues; resource shelves with counts: E-Book, Courseware, Digital Library, Dictionary, Journal, Lecture Video, Open ETD, Useful Link, Virtual Lab. |
| 18 | Mentoring (group) | Dashboard (mentor-assigned banner, tiles Sessions this year, Session attendance %, Action Items; Recent Sessions; Mentoring Engagement Score across years; Session Frequency chart), My Sessions (search + filters), Action Items ("tasks assigned by your mentor"), Escalations ("raise concerns about your mentoring experience to the department", confidential; needs a mentor). |
| 19 | My sports profile | "Getting started with Sports" checklist with progress bar (2 of 5, 40 %): open profile, ask to join a sport, see your sports, see events and results, check on-duty days; "No sports profile yet". |
| 20 | My sports | Sports the student plays (with position); Export, Filter, Sort, search. |
| 21 | Events & results | Tournaments entered and result; Export, Filter, Sort, search. |
| 22 | My on-duty days | OD letters: tabs All / Draft / Issued / Cancelled; Filter, Sort by date, Export. |
| 23 | My achievements | Credited achievements list; Export, Sort. |
| 24 | My requests | Sports requests (ask to join a sport): tabs All / Pending / Decided, Create, Export, Filter, Sort. |
| 25 | Campus Helpdesk | Tickets table: Ticket ID (link), Title, Category (IT/Wifi, Electrical, Plumbing, Civil Maintenance...), Priority chip (Critical / High / Medium), Raised on, Status, Assigned to; Filters, search, Create Ticket, 20/page. NOTE: the list showed 66 tickets with other people's complaints; scoping looked wrong (privacy risk). |

### 1a. My Profile tabs
- **Basic Info** (header card: avatar, name, Active badge, enrolment no, Degree, Branch, Batch, Year/Sem, Section, signature box). Collapsible sections, nearly all fields greyed (read-only, "managed by your institution, contact the academic office"). Field names only:
  - Admission Details > Academic Identity: Admission ID, Enrollment Number, Roll Number. Programme Details: Level, Degree, Program, Admitted Batch, Master Batch, Current Year, Current Semester, Section. Admission Info: Date of Join, Confirmed Date, Admission Type, Lateral Entry, Spot Admission, Quota, Referred By, Status, Semester, DEB ID. Scholarship: Has Scholarship, Scholarship Amount, Eligible for Laptop, Reimbursement Eligible, Entrance Exam Scholarship Eligible. Enrollment Status.
  - Personal Details > Basic Information: First, Middle, Last Name, Name as per Aadhaar, Name as per SSC. Contact: Mobile (with country code), Alternate Mobile, Email, Alternate Email, Password. Identity & Documents: Aadhaar Number, APAAR ID, NIC. Personal Information: Date of Birth, Gender, Blood Group, Differently Abled, Mother Tongue, Languages Known, Identification Mark 1 and 2. Category & Reservation: Nationality, Religion, Caste, Sub Caste, Claimed Category, Allotted Caste Category. Communication Address: Line 1, Line 2, Pincode, City, District, State, Country. Permanent Address: "Same as current" tick + the same seven fields.
  - Parent & Guardian Details: Father (Name, Email, Occupation, Income, Aadhaar), Mother (Name, Mobile with code, Email, Occupation, Aadhaar), Guardian (Name, Mobile, Email, Occupation, Relation).
  - Qualifying Examination Details: Entrance Examination, Hall Ticket Number, Rank. Educational Qualifications: SSC/10th (name, hall ticket, school, board, month-year, score type, total, secured, school address, city, state) and Intermediate/12th (same plus percentage, group marks, group marks %, language marks).
  - Required fields carry a red asterisk (Roll Number, Mobile, Aadhaar). No bank, health, hostel or transport fields. No completeness meter, no per-field "request change" flow was visible.
- **Academic Performance**: four tiles (Current CGPA, Latest SGPA, Credits Earned, Total Backlogs), a Backlogs panel (empty-state art), then per-semester accordions with SGPA and CGPA in the header; open semester = table Subject Code, Subject Name, Grade, Credits, Status, Internals, Actions (eye icon for detail).
- **Academic Journey**: vertical timeline of semesters: Active/Current or Promoted, tags for Batch, Programme, Classroom (section), Course Registration status (Completed / Pending).
- **Attendance**: semester pills (1, 2, 3), tiles Final Attendance %, Primary Attendance %, Class Average %, Total Classes (attended/held); table Subject + coloured bar + red/green % pill + attended/held; month calendar on the right with Present / Absent / Partially Present colours and "hover a date to see details".
- **Memos**: table Semester, Month/Year, Exam Type, Status (grade-memo records).
- **Certificates**: document checklist with Status ("Originals Not Submitted") and Uploaded File: Aadhaar Card, SSC/10th and 12th marks cards, UG Original Degree, UG Marks Card, Study/Conduct, Transfer, Migration, NSS, NCC, Sports, Ex-Serviceman, Caste, Economically Backward, Photo, Signature.

### 1b. Course workspace (per subject)
- **Course**: unit/topic outline built by Medha AI ("Medha-authored, faculty-reviewed"), progress % ("0 of 49 topics complete"), "Start course", tabs Report / About / Outline; units with topic counts and per-topic Start; "View SLM" button.
- **Assessments**: tabs Active / Completed / Practice; sections Quizzes and Assignments.
- **Resources**: Title, Units, Topics, View Resource.
- **Attendance** (this subject): tiles Sessions Completed, Sessions Attended, Student Attendance Rate, Classroom Attendance Rate; table per session: date, from, to, Present/Absent, Topic taught, Session Feedback; 10/page.
- **LTI Content**: third-party tool content (1EdTech LTI certified).

## 2. Comparison with CampusTwin (student side)

| CampX feature | Status | Our route / note |
|---|---|---|
| Notice board feed | PARTIAL | /dashboard/announcements. Missing: reactions, comments, polls, urgent/important filter chips, right rail with deadlines + high priority, PDF attachment cards. (Student home has NoticesCard.) |
| Events with attendance | PARTIAL | /dashboard/calendar lists events as dates; no event cards with poster, venue, speaker, mode, "attended" count, no invite/RSVP. |
| Profile: personal details | PARTIAL | /dashboard/details (src/components/details/my-details-form.tsx): name, admission no, DOB, gender, class, roll, teacher, year, APAAR/ABC (editable), email, phone, parents (phone/email editable). Missing on student's own page: address, blood group, category, religion, nationality, mother tongue, medical, emergency, identity, qualifications (those live office-side in students/[id]). |
| Profile: admission info, programme, scholarship flags | PARTIAL | Office-side only; student does not see admission type, quota, date of join, DEB/PEN, laptop/reimbursement eligibility. |
| Profile: previous qualification (SSC, 12th, entrance rank) | MISSING | No fields at all (previous school only). |
| Profile: parent details (occupation, income, Aadhaar) | MISSING | Only name, relation, phone, email. |
| Profile: current vs permanent address | MISSING | Single address (address_line, city, state, pincode); no district, no permanent address. |
| Profile: required-field markers / completeness | MISSING | No completeness indicator. |
| Academic performance (CGPA, SGPA, backlogs, per-semester table) | HAVE | /dashboard/results + /dashboard/progress + /dashboard/courses (backlog-actions). Check: single "Performance" view with tiles + backlog panel would be tidier. |
| Academic journey timeline | MISSING | No semester-by-semester history view (promotion data exists). |
| Attendance per subject + calendar + class average | PARTIAL | /dashboard/attendance, /dashboard/lectures (per-course %, minimum %, topics tab). Missing: class-average comparison, per-session list with topic taught and present/absent, month calendar with hover. |
| Memos / grade card records | PARTIAL | /dashboard/results (grade cards), /dashboard/transcripts is office. No student list of memo records. |
| Documents checklist + upload | MISSING | No student document list/upload; /dashboard/certificates is issue-on-request only. |
| Learning management (subject list, faculty, credits, type) | PARTIAL | /dashboard/courses ("My courses"); faculty names and type column to check. |
| Course page: outline, topic progress, resources, per-subject attendance | PARTIAL | /dashboard/lessons / lectures?tab=topics (topics and materials, syllabus done). No student-side topic completion tick, no per-subject workspace shell. |
| My Assessments (all quizzes/assignments in one list with To do / Submitted / Results / Missed) | PARTIAL | /dashboard/tests (online tests, proctoring) and /dashboard/homework are separate; no combined list with due-soon ordering and status chips. |
| Certification courses | MISSING | Nothing (add-on/value-added courses). |
| Integrated assignments | MISSING | Nothing cross-subject. (/dashboard/projects is project guide flow.) |
| Timetable month/week/day | PARTIAL | /dashboard/schedule exists; confirm month/week/day views and click-for-details. |
| Feedbacks | HAVE | /dashboard/course-feedback (per teacher, windows). |
| Surveys | HAVE | /dashboard/outcomes/surveys. |
| Student services (request any service, track number/status) | PARTIAL | /dashboard/certificates + /dashboard/forms + /dashboard/my-requests + grievances; no single "Create new request" with service picker and request numbers. |
| Course registration (current + previous) | HAVE | /dashboard/courses (semester registration, electives, CBCS, repeat). |
| Hall tickets (regular / supplementary / internal) | PARTIAL | /dashboard/exam-timetable has hall ticket + exam registration; no three-button Hall Ticket page and no internal-exam ticket. |
| Discussion forum per subject | HAVE | /dashboard/discuss, /dashboard/talk. Missing nothing vital; CampX has subject filter + sort. |
| Payments (academic, exam, transport registration) | PARTIAL | /dashboard/fees (+pay, payment receipts). Exam fees and transport seat registration not as separate student payment types. |
| Exam results page by exam type | HAVE | /dashboard/results. |
| OPAC / library | HAVE | /dashboard/library (+search, eresources, holds). Check shelves by resource type and issued/dues tiles. |
| Mentoring: dashboard, sessions, action items, escalations | MISSING | Student side absent. Only the mentor's "My mentees" panel exists in higher-ed staff home. |
| Sports profile, sports, events and results, OD days, achievements, sports requests | MISSING | No sports module. Leave has "Event or sports" on-duty kind only. |
| Campus helpdesk (tickets with category, priority) | PARTIAL | /dashboard/grievances, /dashboard/facilities (room problems). No general campus ticket with category and priority for students. |
| Ask AI assistant in every page | MISSING | /dashboard/twin is staff only; students get it later (owner order: AI last). |
| What's New / release notes | MISSING | No in-app changelog. |
| Language switch in profile menu | HAVE (later) | Translations are the last step per owner. |
| Upcoming deadlines rail | MISSING | No deadlines widget on notice board or home. |

CampusTwin has things CampX student lacks: fees scholarships, leave/medical requests with proof, ID card, e-portfolio, transport live bus, hostel passes and mess, projects, graduation clearance, supplementary and revaluation, relaxations, grievances, certificates from Desk.

## 3. What our student dashboard lacks, ranked

Rank = what the owner will feel first when comparing screens. Edition in brackets, size S/M/L.

1. Own-profile completeness: show everything the school holds (address current + permanent, blood group, category, religion, nationality, mother tongue, parents' occupation, previous qualifications, admission info) read-only with "ask office to correct" (all editions, M). Add required markers and a "profile X% complete" meter (S).
2. Document checklist + upload for the student (photo, signature, marks cards, TC, migration, caste, etc.) with status Submitted / Verified / Pending originals (college, university, M; school S with a shorter list).
3. One "My assessments" list: tests, quizzes, homework/assignments by due date with chips To do, Submitted, Results, Missed, Past (all editions, M).
4. Notice board upgrade: Urgent / Important / Polls chips, upcoming-deadlines + high-priority rail, reactions and comments (comments only where the institution allows), attachment cards (all, M). Polls (M, extra).
5. Attendance depth: per-session list with topic and present/absent, class average, calendar with hover (college, university, M).
6. Student performance page: tiles (CGPA, SGPA, credits, backlogs) + backlog panel + per-semester accordions with internals and detail (college, university, S since data exists).
7. Academic journey timeline per semester with registration status (college, university, S).
8. Student service requests: one "Create new request" with a picker, request number, status (all, M; reuse Desk and forms).
9. Mentoring for students: mentor card, sessions, action items, confidential escalation, engagement chart (college, university, L; needs mentor-session data in HR or Desk).
10. Sports and co-curricular: sports profile, requests to join, events and results, OD letters, achievements (college, university, L; likely its own product module later).
11. Events as cards with RSVP and "attended" (college, university, M).
12. Hall tickets page with Regular, Supplementary, Internal buttons (college, university, S).
13. Timetable: confirm month/week/day with class detail (all, S to M).
14. Course workspace per subject: outline with topic progress the student can tick, resources, per-subject attendance in one place (college, university, L).
15. Certification / value-added courses and Integrated (cross-subject) assignments (college, university, M each).
16. Campus helpdesk: ticket with category and priority for hostel, IT, maintenance (college, university, M; Desk already holds tickets).
17. Payments tiles: exam fee and transport seat registration as separate flows (all, M).
18. In-app "What's New" release notes (all, S).
19. Student AI assistant (later by owner order, L).

## 4. UX notes worth copying in spirit

- Every list page has the same frame: search box, Filters button, count, pagination size; and a friendly empty state that says WHO fills it ("the admin team will add you"). Ours should always name who acts next.
- Status chips with counts on top of lists (All 1, To do 0, Submitted 0, Results 1, Missed 0) beat tabs without numbers.
- Checklist-with-progress onboarding card (sports "2 of 5 done, 40 %") is a nice way to teach a new module; reuse for first-login of students (profile, documents, course registration).
- Attendance colours: one coloured bar per subject and a red pill under the minimum; calendar legend Present / Absent / Partially Present.
- Profile header card (avatar, status badge, degree, branch, batch, year/sem, section) gives identity at a glance; fields grouped in collapsible sections.
- Course pages with a left sub-menu (Course, Assessments, Resources, Attendance) keep everything of one subject together.
- Export buttons on student lists (sports pages) are cheap and liked.
- AI entry as a persistent button top right that opens a side panel without leaving the page.
- What not to copy: 5-15 s "Initializing Workspace" spinners and blank pages, raw i18n key text shown on screen ("common.filters ... returned an object"), a helpdesk list that is not clearly scoped to the student, a profile page full of greyed fields with a live "Save Changes" button, and a small content width on wide screens (notice feed leaves large empty margins).
