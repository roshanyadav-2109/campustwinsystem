# CampusTwin design handoff

For engineers applying the design to the React product. Frozen 24 December 2026.
Rules: `PRINCIPLES.md`. Live: https://design.campustwin.org/campustwin/dashboard (student pages) and https://design.campustwin.org/campustwin/system (every piece). Files below are in `design/campustwin/`.
Copy the values and the behaviour, not the code: these pages are plain scripts with sample data. Desktop only.

## 1. Values

All are CSS variables at the top of `dashboard.css`; the names are in brackets.

### Colour

| Use | Value |
|---|---|
| Page, white block in a section (`--page`, `--in`) | #ffffff |
| Section, field, grey button, mark box (`--sec`) | #f4f4f4 |
| The same under the pointer (`--sec2`) | #e9e9e9; a grey button #eeeeee (`--over`) |
| Table row under the pointer or open (`--row`), round row button on white | #ececec |
| Table heading (`--th`), round button of an open row | #e2e2e2 |
| Round row button under the pointer | #d8d8d8 |
| Text, focus ring, mark box ring (`--ink`) | #17181b |
| Text of a disabled control, placeholder | #5c5e63 |
| Black bar and top bar (`--black`), under the pointer (`--black2`) | #111215, #26282d |
| Search field in the bar, focused | #2f3238, #3b3f46 |
| Open section's mark in the bar | #e8312a |
| New notice dot on the bell | #ff7a14 |
| Main button, top to bottom | #da1b2d, #c60a1c at 52%, #b20014; inside top edge white 42% |
| Main button, hover | #c20d1f, #ae0012, #9b000e |
| Main button, pressed | #a90010, #98000d, #87000a |
| Problem, required star (`--alert`) | #d90000 |
| Good, switch on, done (`--tick`) | #34c759 |
| Absent or declined sign (`--cross`) | #e5121b |
| On leave sign, tick box, round mark, main graph blue (`--pick`, `--g1`) | #0f62fe; a chosen tick box is #2670ff to #0f5ff8 |
| Edge of an empty tick box (`--ring`) | 1.5 inside, #8b9099 |
| Chosen (`--on`), a choice under the pointer (`--onh`) | #d9edff, #eff7ff |
| Open page in the second menu (`--self`) | fade left to right, rgb 42 94 224 at 20%, 8% at 55%, 0 at 90%; bar 3 wide #2a5ee0 |
| Quick link, top to bottom | #d0e9ff, #c3e2ff at 52%, #b6dbff; hover #b8deff, #a9d6ff, #9bceff |
| Graph: middle, comparison, dashed, gridline and empty bar | #5c9dff, #a6c8ff, #4f86e3, #cfdff8 |
| Three series (`--b-1` to `--b-3`), fourth part of a split (`--b-4`) | #0a2f86, #0f62fe, #5c9dff, #a6c8ff |
| Switch off, disabled off, disabled on | #858a92, #c6c9ce, #a3e2b3 |
| Vertical line in a table (`--hl`) | 1px black 30%; sharp screens 0.5px black 75% |
| Shadow of what floats (`--float`) | 0 8 28 black 12%, 0 1 4 black 7% |
| Page behind the side panel, behind a question | #111215 at 34%, at 45% |

### Type: Inter, own files, figures of equal width

| Use | Weight | Size/line | Letter space |
|---|---|---|---|
| Page title, panel and question title | 640 | 25/32 | -0.022em |
| Card or section title, value in a shared fact | 600 | 15.5/22 | -0.011em |
| Text | 400 | 13.5/20 | -0.003em |
| Strong text, button, chosen label | 590 | 13.5/20 | -0.005em |
| Small label | 430 | 12/16 | 0.008em |
| Large figure; in an insight | 640 | 36/40; 30/36 | -0.03em |
| Table heading | 650 | 14/20 | |
| Figure with a rise or fall | 700 | 16/20 | -0.01em |
| Calendar day | 500 | 16/16 | -0.01em |

### Size and space

| What | Value |
|---|---|
| Corners | 8; mark box, list row, tooltip 5; row in a dropdown 6; table 2; page under the bars 12 |
| Gap between blocks | 16 |
| Black bar, top bar, second menu | 84 wide, 60 high, 200 wide |
| Page inside space | 28 top, 40 sides, 72 bottom; at 1340 and less 24, 28, 64 |
| Grey section inside space | 22 top, 28 sides, 24 bottom; at 1340 and less 20, 24, 22 |
| Bar item, second menu item | 64 high, icon 24; 40 high (36 on screens up to 800 high) |
| Button | 44 high, 20 sides (17 beside an icon); small 34 high, 12 sides; icon button 36; round row button 24 |
| Field, filter, choice | 46 high, 14 sides; 34 high; 42 high |
| Table cell | 48 high, 16 sides, heading 46; timetable cell 66 |
| Mark box | 38 high, 5 of white on every side, in a 48 cell |
| Tick box and round mark | 18; in a choice 14 |
| Switch | 42 by 26, knob 20, 3 from the edge, slides 16 |
| Sign (tick, cross, leave) | 21; file icon 24 in a list, 32 where chosen |
| Insight block | 166 high, four at most; Overview uses 12 columns, 7 and 5 |
| Shared fact block | 10 top, 16 sides, 11 bottom; 28 below the row |
| Side panel | 460 wide, a paper 620; at 1340 and less 420. The page makes room: 436 or 410 |
| Question | 420 wide, 28 top, 32 sides |
| Icon line | 18 wide icon 1.85, small 2.15, bar 1.55 |

Checked at 1280, 1440 and 1920. The page changes at 1340 and 1100. Rules under 760 are left over; mobile is not designed.

### Time

| What | Value |
|---|---|
| Hover, chosen, tick box edge | 150 ms |
| Button state (words and red fade together), switch track, tick drawn | 200 ms |
| Switch knob | 250 ms |
| Button press | to 97% in 120 ms, back in 350 ms |
| Side panel | opens 280 ms, closes 170 ms, ease-in |
| Dropdown, question, notice | 180, 220, 300 ms, rise 10 |
| Spinner; loading bars | 800 ms; 1.6 s |
| Notice at the bottom | stays 12 s |
| "Done" on a button | 1.8 s, then its next state |

Easing: cubic-bezier(.16, 1, .3, 1). With reduced motion there is none of it.

## 2. Components

| Component | States | Drawn by |
|---|---|---|
| Black bar, second menu | rest, hover, open, focus; TALK opens a new page | `dashboard-menus.js` `menus()`; `dashboard.css` `.rail`, `dashboard-menus.css` `.side` |
| Bar with no second menu (up to seven pages) | same | `system.js` `shell()` with `few` |
| Top bar: search, bell, account | closed, results, new notice | `dashboard.js`, `dashboard.css` `.top`, `.find`, `.hits` |
| Page title, with its button and round back arrow | arrow only without a second menu or from a list | `page-kit.js` `K.head()`, `kit.js` `U.back()` |
| Shared facts row | | `page-kit.js` `K.common()` |
| Insights row | normal, problem, with rise or fall | `page-kit.js` `K.insights()`, `K.fig()`, `K.mini()`, `K.minicols()`, `K.spark()` |
| Button: main, `sec` grey, `low` plain, `sm` small, `del` | rest, hover, pressed, focus, not yet | `kit.js` `U.btn()`; `dashboard.css` `.btn` |
| Sending button | ready, not yet, working, done, failed; one size | `dashboard.js` `act()`, `acts()` |
| Icon button, link | rest, hover, open, disabled | `kit.js` `U.icon()`, `U.lnk()` |
| Round row button | rest, hover, open | `dashboard.css` `.rd` |
| Field, list, date range | rest, hover, focus, problem, read-only, disabled, required | `kit.js` `U.fld()`, `U.text()`, `U.sel()`, `U.range()` |
| List with search, filter of many | closed, open, nothing found, chosen | `kit.js` `U.combo()`, `U.many()` |
| Choice, tick box, round mark | empty, hover, chosen, some, disabled | `kit.js` `U.chips()`, `U.check()` |
| Switch | on, off, saving, disabled; goes back if not saved | `kit.js` `U.tgl()`, `U.flip()` |
| Upload and file row | empty, dragged over, uploading, ready, failed | `kit.js` `U.drop()`, `U.file()`, `U.ftype()` |
| Save bar | hidden, changes, problem | `kit.js` `U.save()`; `kit.css` `.save` |
| Menu, tabs | closed, open; chosen | `kit.js` `U.menu()`, `U.tabs()` |
| Simple table with filters, own records | rest, hover, open, filtered, empty, Show more | `page-kit.js` `K.table()`, `K.detail()` |
| Working table | sorted, ticked, some ticked, filtered, pages; keeps its state on return | `kit.js` `U.grid()` |
| Marks | rest, hover, focus with note, changed (bold), not possible, read only | `kit.js` `U.marks()`; `kit.css` `.ed`, `.mnt`, `.shut` |
| Marking attendance | none, present, absent, late, on leave | `kit.js` `U.attend()` |
| Register | wide and long, first column stays | `system.js` `register()` |
| Empty, loading, failed table | | `kit.js` `U.one()`, `U.skel()` |
| Side panel, facts in it | opening, open, swapped by another row, closing | `dashboard.js` `panel()`, `facts()`, `shut()`; `page-kit.js` `K.panel()` |
| Question, delete question | | `dashboard.js` `ask()`, `kit.js` `U.del()` |
| Notice at the bottom, tooltip | with Undo or Close | `dashboard.js` `toast()`, `tipAt()` |
| Message on the page | problem, offline, information, done, new version | `kit.js` `U.msg()` |
| Empty and full page states | | `kit.js` `U.state()` |
| Status sign and word | sign alone in a list, with its word in details | `dashboard.js` `sig()`, `said()`, `status()`; word list in `system.js` `WORDS` |
| One line, columns | point, keyboard | `page-kit.js` `K.area()`, `K.cols()` |
| Several lines, grouped columns, parts, progress, bars | three series, four parts at most | `kit.js` `U.lines()`, `U.groups()`, `U.split()`, `U.prog()`, `U.bars()` |
| Person, discussion, timetable, calendar | | `kit.js` `U.av()`, `U.per()`, `U.thread()`, `U.week()`; `dashboard.js` `month()` |
| Papers (grade card, hall ticket, receipt) | view, download, print | `pages.js`; `lower-half.css` `.doc` |
| Icons | outline, `fill` | `dashboard.js` `ph()`; Hugeicons free, `assets/icons/huge/`; file icons `assets/icons/files/` |

Example pages, all in `system.js`: `x-list`, `x-detail`, `x-form`, `x-settings`, `x-marklist`, `x-marks`.

Marks: Enter and arrows move down and up, a column can be pasted, leaving with unsaved marks asks first. Send for approval saves first and stops at a mark that is not possible. Waiting for approval has one button, Take back. Approved has none. Sent back can be typed in again.

## 3. Student pages and routes

Drawn:

| Design page | Route | Function |
|---|---|---|
| Overview (`#home`) | `/dashboard` | `dashboard.js` |
| Attendance and topics | `/dashboard/attendance` | `pages.js` `P.attendance` |
| Assignments | `/dashboard/homework` | `P.assignments` |
| Results | `/dashboard/results` | `P.results` |
| Exam timetable | `/dashboard/exam-timetable` | `P.exams` |
| Fees | `/dashboard/fees` | `P.fees` |
| Courses | `/dashboard/courses` | `P.courses` |
| Personal details | `/dashboard/details` | `P.details` |
| Leave | `/dashboard/leave` | `P.leave` |
| Library | `/dashboard/library` | `P.library` |

In the menu, page not drawn. Build these from the patterns above:

| Name | Route | Name | Route |
|---|---|---|---|
| Schedule | `/dashboard/schedule` (piece: `U.week()`) | Course discussion | `/dashboard/discuss` (piece: `U.thread()`) |
| New request | `/dashboard/new-request` | Projects | `/dashboard/projects` |
| My requests | `/dashboard/my-requests` | Certification courses | `/dashboard/certification-courses` |
| Grievance | `/dashboard/grievances` | Tests | `/dashboard/tests` |
| Certificates | `/dashboard/certificates` | Graduation | `/dashboard/graduation` |
| Notices | `/dashboard/announcements` | Course surveys | `/dashboard/outcomes/surveys` |
| Forms and surveys | `/dashboard/forms` | Course feedback | `/dashboard/course-feedback` |
| Calendar | `/dashboard/calendar` | My portfolio | `/dashboard/portfolio` |
| Who to contact | `/dashboard/contacts` | ID card | `/dashboard/id-card` |
| Scholarships | `/dashboard/scholarships` | Hostel | `/dashboard/hostel` |
| Transport | `/dashboard/transport` | TALK | its own address, else `/dashboard/talk` |

Staff examples: marks list and marks entry `/dashboard/marks`, students `/dashboard/students` and `/dashboard/students/[id]`, new notice `/dashboard/announcements`. Modules is our console, `/console/school/[id]/settings`. Menus must still come from the route registry, `src/editions/registry.ts`: it knows role, edition and module. This is a college student's menu; do not hard-code it.

## 4. Shown in the design, not ready in the product

Read from the code on 24 December 2026, not from a running copy. Do not fill any of these with made-up data.

| Design shows | In the product now | Do |
|---|---|---|
| Recent activity on the Overview | No such list. Submissions, corrections, results and payments are each stored | Write one read that joins them, or leave the card out |
| Teacher's name in Classes today and in a class's details | `student_today` and `my_course_sessions` do not return it. The timetable has it | Add it to both, or leave the row out |
| Attendance by week | Not returned. The student's classes are (latest 400) | Count it from them |
| A subject's own minimum, "4 more classes needed" | The subject stores its minimum. The student page uses the institution's | Use the subject's, then count |
| Class average of attendance | Returned only with three or more students | Leave the row out when empty |
| "Other teacher" in the timetable | A substitute is stored, but the student timetable does not read it. Room changes and cancelled classes are not stored | Read it, or leave the mark out |
| "Take back" and Undo on a leave or correction request | No such action found for a student; a revaluation request can be withdrawn | Build it, or leave both out |
| "I was present" on an absent class | Exists, within 15 days | Hide it after that |
| Send for approval, Take back, Sent back on marks | Schools only, for one exam at a time, decided by the principal. Colleges and universities release marks. The example is a university | Use Send for approval in schools and Release elsewhere |
| Marks sheet with several exams and a total | The sheet exists, with a status per exam | Status and read-only belong to each column |
| Marks sent for approval are read only | The entry form does not lock its boxes | Add the lock |
| File icon family by sign-in | The institution's sign-in methods are stored; no family setting | Derive it: Google, Microsoft, otherwise ours |
| Leave proof, assignment file, link and note | Exist | None |
| Module names in the console | Fees, Library, Homework, Staff leave, Transport | Turning off must count who loses it |
| Number of people in a turn-off question | Not checked | Count it, or leave the number out |
| Names, marks, dates, 88%, notices | Sample data | Replace |

Schools use the same pieces with their own words (class, term, report card, homework) and no TALK, credits, SGPA or course registration.

## 5. Not checked

Safari, Firefox, a Mac, a real screen reader, a real printer. Company file icons: see `assets/icons/files/SOURCES.md` before shipping; the written permission is to be kept by the company.
