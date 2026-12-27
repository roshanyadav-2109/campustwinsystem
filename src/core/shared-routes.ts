// Pages every edition has today. Pages that belong to one edition only are
// declared in that edition's folder (src/editions/<edition>/routes.ts).
import {
  DashboardIcon, ProgressIcon, AttendanceIcon, MarksIcon, StudentsIcon,
  AnnounceIcon, CalendarIcon, ReportIcon, LeaveIcon, AllotmentIcon,
  PromotionIcon, RoleStudentIcon, BusIcon, BusRidersIcon, FeesIcon, LibraryIcon,
  HomeworkIcon, StaffHrIcon, ManageIcon, ActivityIcon,
} from "@/components/icons";
import { ALL_ROLES as ALL, type RouteDef } from "@/core/routes";

export const SHARED_ROUTES: RouteDef[] = [
  { href: "/dashboard", icon: DashboardIcon, labelKey: "nav.dashboard", roles: [...ALL, "support", "transport"], group: "home" },
  // the school nurse (0260): medical records, schools only; parents see their own child's
  { href: "/dashboard/health-room", icon: StaffHrIcon, labelKey: "nav.healthRoom", roles: [], group: "students", editions: ["school"], types: ["medical_officer"] },
  { href: "/dashboard/health", icon: StaffHrIcon, labelKey: "nav.childHealth", roles: ["guardian"], group: "students", editions: ["school"] },
  // teachers have no transport job (the page only told them so); families see their own bus, office and the in-charge run it
  { href: "/dashboard/transport", icon: BusIcon, labelKey: "nav.transport", roles: ["student", "guardian", "office", "transport"], module: "transport", group: "campus", types: ["transport_head"] },
  { href: "/dashboard/transport/riders", icon: BusRidersIcon, labelKey: "nav.transportRiders", roles: ["office"], module: "transport", group: "campus", types: ["transport_head"] },
  { href: "/dashboard/progress", icon: ProgressIcon, labelKey: "nav.myProgress", roles: ["student"], group: "academics" },
  { href: "/dashboard/progress", icon: ProgressIcon, labelKey: "nav.childProgress", roles: ["guardian"], group: "academics" },
  { href: "/dashboard/progress", icon: ProgressIcon, labelKey: "nav.progress", roles: ["subject_teacher", "class_teacher", "principal"], group: "academics" },
  { href: "/dashboard/courses", icon: MarksIcon, labelKey: "nav.courses", roles: ["office", "principal", "student", "guardian", "class_teacher"], group: "academics", editions: ["college", "university"] , types: ["dean", "dept_head", "programme_coord", "exams_head", "exams_deputy", "exams_staff", "advisor"] },
  { href: "/dashboard/discuss", icon: AnnounceIcon, labelKey: "nav.discuss", roles: ["subject_teacher", "class_teacher", "principal", "student"], group: "academics", editions: ["college", "university"], types: ["dean", "dept_head", "programme_coord"] },
  { href: "/dashboard/lectures", icon: AttendanceIcon, labelKey: "nav.lectures", roles: ["subject_teacher", "class_teacher", "principal", "office", "student"], group: "academics", editions: ["college", "university"] , types: ["dean", "dept_head", "programme_coord"] },
  { href: "/dashboard/relaxations", icon: LeaveIcon, labelKey: "nav.relaxations", roles: ["subject_teacher", "class_teacher", "principal", "office"], group: "academics", editions: ["college", "university"] , types: ["dean", "dept_head", "programme_coord", "exams_head"] },
  { href: "/dashboard/supplementary", icon: ReportIcon, labelKey: "nav.supplementary", roles: ["office", "principal"], group: "academics", editions: ["college", "university"], types: ["exams_head", "exams_deputy", "exams_staff"] },
  { href: "/dashboard/revaluation", icon: ReportIcon, labelKey: "nav.revaluation", roles: ["office", "principal"], group: "academics", editions: ["college", "university"], types: ["exams_head", "exams_deputy", "exams_staff", "revaluation"] },
  { href: "/dashboard/workload", icon: ReportIcon, labelKey: "nav.workload", roles: ["office", "principal"], group: "staff", editions: ["college", "university"], types: ["dean", "dept_head", "programme_coord", "exams_head"] },
  { href: "/dashboard/exam-cell", icon: ReportIcon, labelKey: "nav.examCell", roles: ["office", "principal"], group: "academics", editions: ["college", "university"], types: ["exams_head", "exams_deputy", "exams_staff", "confidential"] },
  { href: "/dashboard/seating", icon: ReportIcon, labelKey: "nav.seating", roles: ["office", "principal"], group: "academics", editions: ["college", "university"], types: ["exams_head", "exams_deputy", "exams_staff"] },
  { href: "/dashboard/scripts", icon: ReportIcon, labelKey: "nav.scripts", roles: ["subject_teacher", "class_teacher"], group: "academics", editions: ["college", "university"], types: ["exams_head", "confidential", "evaluator"] },
  { href: "/dashboard/question-papers", icon: ReportIcon, labelKey: "nav.questionPapers", roles: ["subject_teacher", "class_teacher", "principal", "office"], group: "academics", editions: ["college", "university"], types: ["exams_head", "exams_deputy", "exams_staff", "confidential", "moderator"] },
  { href: "/dashboard/invigilation", icon: ReportIcon, labelKey: "nav.invigilation", roles: ["subject_teacher", "class_teacher"], group: "academics", editions: ["college", "university"], types: ["exam_centre", "exams_head", "exams_deputy", "exams_staff"] },
  { href: "/dashboard/transcripts", icon: ReportIcon, labelKey: "nav.transcripts", roles: ["office", "principal"], group: "academics", editions: ["college", "university"], types: ["exams_head", "exams_deputy", "exams_staff"] },
  // graduation (0480-0485): degree audit, clearance (no dues), convocation; departments that clear students open it by their position type,
  // other staff named on a department open it from a link (not in their menu)
  { href: "/dashboard/graduation", icon: ReportIcon, labelKey: "nav.graduation", roles: ["office", "principal", "student"], group: "academics", editions: ["college", "university"], types: ["exams_head", "exams_deputy", "exams_staff", "dean", "dept_head", "programme_coord", "librarian", "finance_head", "student_affairs"] },
  { href: "/dashboard/graduation", labelKey: "nav.graduation", roles: ["subject_teacher", "class_teacher", "support"], group: "academics", editions: ["college", "university"], menu: false },
  // final-year / semester projects (0980): students, any teacher (guide, panel), HoD / dean / coordinator run them; colleges and universities only
  { href: "/dashboard/projects", icon: HomeworkIcon, labelKey: "nav.projects", roles: ["subject_teacher", "class_teacher", "principal", "office", "student"], group: "academics", editions: ["college", "university"], types: ["dean", "dept_head", "programme_coord", "accreditation"] },
  // certification courses the institution runs (0996): students apply and download certificates; HoD, IQAC, office and the course coordinator run them; the MOOC side stays under Courses
  { href: "/dashboard/certification-courses", icon: HomeworkIcon, labelKey: "nav.certCourses", roles: ["subject_teacher", "class_teacher", "principal", "office", "student"], group: "academics", editions: ["college", "university"], types: ["dean", "dept_head", "programme_coord", "accreditation"] },
  // accreditation (0270): the IQAC, the head, a Registrar where the head ticked it; teachers write their courses' outcomes
  { href: "/dashboard/accreditation", icon: ReportIcon, labelKey: "nav.accreditation", roles: ["principal"], group: "academics", editions: ["college", "university"], types: ["accreditation"] },
  { href: "/dashboard/outcomes", icon: ReportIcon, labelKey: "nav.courseOutcomes", roles: ["subject_teacher", "class_teacher"], group: "academics", editions: ["college", "university"] },
  // research records (1117): teachers keep their own; HoD, dean, the research cell and the IQAC confirm and count them
  { href: "/dashboard/research", icon: ReportIcon, labelKey: "nav.research", roles: ["subject_teacher", "class_teacher", "principal"], group: "academics", editions: ["college", "university"], types: ["accreditation", "dept_head", "dean", "head", "deputy_head"] },
  // clubs (1147): students join, teachers in charge run them, the office and head add and close them; the database decides what each sees.
  // Parents see their child's clubs in schools only (the school edition lists the page for them).
  { href: "/dashboard/clubs", icon: StudentsIcon, labelKey: "nav.clubs", roles: ["student", "subject_teacher", "class_teacher", "principal", "office", "support"], group: "campus", types: ["student_affairs"] },
  // course-exit and programme-exit surveys students answer (0491)
  { href: "/dashboard/outcomes/surveys", icon: ReportIcon, labelKey: "nav.courseSurveys", roles: ["student"], group: "academics", editions: ["college", "university"] },
  // course feedback on teachers (0982): students rate each teacher of each registered course; teachers, HoDs and the IQAC read results
  // (what each may read is decided in the database). Not the schools' parent-to-teacher Feedback.
  { href: "/dashboard/course-feedback", icon: ReportIcon, labelKey: "nav.courseFeedback", roles: ["student", "subject_teacher", "class_teacher", "principal", "office"], group: "academics", editions: ["college", "university"], types: ["accreditation", "dept_head", "dean", "head", "deputy_head", "governing", "registrar", "faculty", "advisor", "programme_coord"] },
  { href: "/dashboard/returns", icon: ReportIcon, labelKey: "nav.returns", roles: ["office", "principal"], group: "academics", editions: ["college", "university"], types: ["exams_head", "exams_deputy"] },
  { href: "/dashboard/results", icon: ReportIcon, labelKey: "nav.results", roles: ["class_teacher", "principal", "office", "student", "guardian"], group: "academics", editions: ["college", "university"] , types: ["dean", "dept_head", "programme_coord", "exams_head", "exams_deputy", "exams_staff"] },
  // Exam timetable and admit cards (hall tickets in colleges: registered courses only)
  { href: "/dashboard/exam-timetable", icon: CalendarIcon, labelKey: "nav.examTimetable", roles: ["subject_teacher", "class_teacher", "principal", "office", "guardian", "student"], group: "academics" , types: ["exams_head", "exams_deputy", "exams_staff"] },
  { href: "/dashboard/attendance", icon: AttendanceIcon, labelKey: "nav.attendance", roles: ALL, group: "academics" },
  { href: "/dashboard/schedule", icon: CalendarIcon, labelKey: "nav.schedule", roles: ALL, group: "academics" },
  { href: "/dashboard/tests", icon: MarksIcon, labelKey: "nav.tests", roles: ["subject_teacher", "class_teacher", "principal", "student"], group: "academics", types: ["exams_head", "exams_deputy", "exams_staff"] },
  { href: "/dashboard/lessons", icon: HomeworkIcon, labelKey: "nav.lessons", roles: ["subject_teacher", "class_teacher", "principal", "student"], group: "academics" },
  // a school office has no teaching job (tests and lesson logs are the teachers'); a college office (exam section) keeps them
  { href: "/dashboard/tests", icon: MarksIcon, labelKey: "nav.tests", roles: ["office"], group: "academics", editions: ["college", "university"] },
  { href: "/dashboard/lessons", icon: HomeworkIcon, labelKey: "nav.lessons", roles: ["office"], group: "academics", editions: ["college", "university"] },
  { href: "/dashboard/marks", icon: MarksIcon, labelKey: "nav.marks", roles: ["subject_teacher", "class_teacher"], group: "academics" },
  // schools: teachers enter marks and the principal releases them; colleges keep the office (exam section) here
  { href: "/dashboard/marks", icon: MarksIcon, labelKey: "nav.marks", roles: ["office"], group: "academics", editions: ["college", "university"] },
  // schools: the principal opens Marks to approve and release what teachers send (0252)
  { href: "/dashboard/marks", icon: MarksIcon, labelKey: "nav.marks", roles: ["principal"], group: "academics", editions: ["school"] },
  { href: "/dashboard/students", icon: StudentsIcon, labelKey: "nav.students", roles: ["class_teacher", "principal", "office"], group: "students" },
  // Twin shows on the demo only until it really answers (owner, 27 Dec 2026: no AI pages for real institutions).
  ...(process.env.NEXT_PUBLIC_ETERNITY_SANDBOX === "1" ? [{ href: "/dashboard/twin", icon: AnnounceIcon, labelKey: "nav.twin", roles: ALL.filter((r) => r !== "student" && r !== "guardian"), group: "campus" }] as RouteDef[] : []),
  // TALK: the college or university community forum (schools have none; no parents)
  { href: "/dashboard/talk", icon: AnnounceIcon, labelKey: "nav.talk", roles: ["student", "subject_teacher", "class_teacher", "principal"], group: "campus", editions: ["college", "university"], types: ["student_affairs", "head", "deputy_head", "dean", "dept_head", "programme_coord", "faculty", "advisor"] },
  { href: "/dashboard/announcements", icon: AnnounceIcon, labelKey: "nav.announcements", roles: [...ALL, "support", "transport"], group: "campus" },
  { href: "/dashboard/forms", icon: HomeworkIcon, labelKey: "nav.forms", roles: [...ALL, "support"], group: "campus" },
  { href: "/dashboard/calendar", icon: CalendarIcon, labelKey: "nav.calendar", roles: [...ALL, "support", "transport"], group: "campus" },
  // who handles what, and how to reach them (0266): everyone signed in
  { href: "/dashboard/contacts", icon: RoleStudentIcon, labelKey: "nav.contacts", roles: [...ALL, "transport", "support", "management"], group: "campus" },
  // Activity (1063): everyone's own history of actions; the database decides whose history they may also open
  { href: "/dashboard/activity", icon: ActivityIcon, labelKey: "nav.activity", roles: [...ALL, "support", "transport", "management"], group: "home" },
  { href: "/dashboard/reports", icon: ReportIcon, labelKey: "nav.reports", roles: ["class_teacher", "principal", "office"], group: "academics" },
  // a college/university student or parent has one place for results: Results (Reports is the school report)
  { href: "/dashboard/reports", icon: ReportIcon, labelKey: "nav.monthlyReport", roles: ["student", "guardian"], group: "academics", editions: ["school"] },
  { href: "/dashboard/fees", icon: FeesIcon, labelKey: "nav.fees", roles: ["guardian", "office"], module: "fees", group: "fees", types: ["finance_head"] },
  // a principal sees no money anywhere (owner, 25 Dec 2026; src/lib/money.ts): Fees is for the office, management and the finance head
  { href: "/dashboard/fees", icon: FeesIcon, labelKey: "nav.fees", roles: ["student"], module: "fees", group: "fees", editions: ["college", "university"] },
  // school students see Fees only when the school chooses (parents pay)
  { href: "/dashboard/fees", icon: FeesIcon, labelKey: "nav.fees", roles: ["student"], module: "student_fees", group: "fees", editions: ["school"] },
  // scholarships (0846): students and parents only; the office runs them in Eternity Finance
  { href: "/dashboard/scholarships", icon: FeesIcon, labelKey: "nav.scholarships", roles: ["guardian"], module: "fees", group: "fees" },
  { href: "/dashboard/scholarships", icon: FeesIcon, labelKey: "nav.scholarships", roles: ["student"], module: "fees", group: "fees", editions: ["college", "university"] },
  { href: "/dashboard/scholarships", icon: FeesIcon, labelKey: "nav.scholarships", roles: ["student"], module: "student_fees", group: "fees", editions: ["school"] },
  // scholarships at risk (0983): mentors (colleges), class teachers, HoDs and the head see whose renewal is at risk (attendance, backlog, CGPA)
  { href: "/dashboard/scholarships", icon: FeesIcon, labelKey: "nav.scholarshipsAtRisk", roles: ["class_teacher", "principal"], module: "fees", group: "students" },
  { href: "/dashboard/scholarships", icon: FeesIcon, labelKey: "nav.scholarshipsAtRisk", roles: ["subject_teacher"], module: "fees", group: "students", editions: ["college", "university"], types: ["advisor", "dept_head", "dean", "head"] },
  { href: "/dashboard/library", icon: LibraryIcon, labelKey: "nav.library", roles: ["student", "subject_teacher", "class_teacher", "office"], module: "library", group: "campus", types: ["librarian"] },
  // a school principal only read library figures; a college head keeps it
  { href: "/dashboard/library", icon: LibraryIcon, labelKey: "nav.library", roles: ["principal"], module: "library", group: "campus", editions: ["college", "university"] },
  // library OPAC and e-library (0847): every member searches the catalogue and opens the e-library; a school parent sees the library for the child;
  // the library desk (reservations, e-resources, usage, public catalogue) is in Eternity Operations
  { href: "/dashboard/library", icon: LibraryIcon, labelKey: "nav.library", roles: ["guardian"], module: "library", group: "campus", editions: ["school"] },
  ...["/dashboard/library/search", "/dashboard/library/eresources"].flatMap((href): RouteDef[] => [
    { href, labelKey: "nav.library", roles: ["student", "subject_teacher", "class_teacher", "office"], module: "library", group: "campus", menu: false, types: ["librarian"] },
    { href, labelKey: "nav.library", roles: ["principal"], module: "library", group: "campus", menu: false, editions: ["college", "university"] },
    { href, labelKey: "nav.library", roles: ["guardian"], module: "library", group: "campus", menu: false, editions: ["school"] },
  ]),
  { href: "/dashboard/homework", icon: HomeworkIcon, labelKey: "nav.homework", roles: ["student", "subject_teacher", "class_teacher", "principal"], module: "homework", group: "academics" },
  { href: "/dashboard/homework", icon: HomeworkIcon, labelKey: "nav.homework", roles: ["guardian"], module: "homework", group: "academics", editions: ["school"] },
  { href: "/dashboard/hr", icon: StaffHrIcon, labelKey: "nav.hr", roles: ["subject_teacher", "class_teacher", "principal", "office", "support", "transport"], module: "hr", group: "staff" },
  { href: "/dashboard/leave", icon: LeaveIcon, labelKey: "nav.leave", roles: ["class_teacher"], group: "students" },
  { href: "/dashboard/leave", icon: LeaveIcon, labelKey: "nav.leave", roles: ["student"], group: "students", editions: ["college", "university"] },
  // school students apply leave only when the school chooses (parents apply)
  { href: "/dashboard/leave", icon: LeaveIcon, labelKey: "nav.leave", roles: ["student"], module: "student_leave", group: "students", editions: ["school"] },
  // a college student applies for their own leave; parents only do it in schools
  { href: "/dashboard/leave", icon: LeaveIcon, labelKey: "nav.leave", roles: ["guardian"], group: "students", editions: ["school"] },
  { href: "/dashboard/substitutions", icon: AllotmentIcon, labelKey: "nav.substitutions", roles: ["principal", "office"], group: "staff", editions: ["school"] },
  { href: "/dashboard/front-desk", icon: AnnounceIcon, labelKey: "nav.frontDesk", roles: ["office"], group: "campus" },
  { href: "/dashboard/front-desk", icon: AnnounceIcon, labelKey: "nav.pickupHealth", roles: ["guardian"], group: "students", editions: ["school"] },
  { href: "/dashboard/hostel", icon: ManageIcon, labelKey: "nav.hostel", roles: ["office"], module: "hostel", group: "campus", types: ["hostel", "student_affairs"] },
  { href: "/dashboard/hostel", icon: ManageIcon, labelKey: "nav.hostel", roles: ["principal"], module: "hostel", group: "campus", editions: ["college", "university"] },
  // students (and school parents) use passes, mess, booking and complaints; shown only where the hostel module is on
  { href: "/dashboard/hostel", icon: ManageIcon, labelKey: "nav.hostel", roles: ["student"], module: "hostel", group: "campus" },
  { href: "/dashboard/hostel", icon: ManageIcon, labelKey: "nav.hostel", roles: ["guardian"], module: "hostel", group: "campus", editions: ["school"] },
  { href: "/dashboard/inventory", icon: ManageIcon, labelKey: "nav.inventory", roles: ["office"], group: "campus" },
  // purchase requests (0850): any staff member raises a request for their department and follows it; the store, approvals and orders are in Eternity Operations (office staff are sent there)
  { href: "/dashboard/purchase", icon: ManageIcon, labelKey: "nav.purchase", roles: ["subject_teacher", "class_teacher", "principal", "office", "support", "transport"], group: "campus" },
  { href: "/dashboard/gate-scan", icon: StudentsIcon, labelKey: "nav.gateScan", roles: ["office", "transport"], group: "campus" },
  // discipline log: the principal and class teachers record incidents (schools)
  { href: "/dashboard/discipline", icon: LeaveIcon, labelKey: "nav.discipline", roles: ["principal", "class_teacher"], group: "students", editions: ["school"] },
  { href: "/dashboard/allotments", icon: AllotmentIcon, labelKey: "nav.allotments", roles: ["principal", "office"], group: "staff", types: ["main_admin", "erp_coordinator"] },
  { href: "/dashboard/promotion", icon: PromotionIcon, labelKey: "nav.promotion", roles: ["office", "principal", "class_teacher"], group: "students", editions: ["school", "college", "university"], types: ["exams_head", "exams_deputy"] },
  { href: "/dashboard/details", icon: RoleStudentIcon, labelKey: "nav.details", roles: ["student"], group: "students" },
  // a school parent reads the child's full profile (0993), read-only
  { href: "/dashboard/details", icon: RoleStudentIcon, labelKey: "nav.childDetails", roles: ["guardian"], group: "students", editions: ["school"] },
  // one place to start any request (students and school parents); each entry opens the page that already handles it
  { href: "/dashboard/new-request", icon: AnnounceIcon, labelKey: "nav.newRequest", roles: ["student"], group: "home" },
  { href: "/dashboard/new-request", icon: AnnounceIcon, labelKey: "nav.newRequest", roles: ["guardian"], group: "home", editions: ["school"] },
  { href: "/dashboard/id-card", icon: StudentsIcon, labelKey: "nav.idCard", roles: ["student"], group: "students" },
  { href: "/dashboard/id-card", icon: StudentsIcon, labelKey: "nav.idCard", roles: ["guardian"], group: "students", editions: ["school"] },
  // student e-portfolio (0484): the student keeps it, school parents read it, staff who look after the student verify items
  { href: "/dashboard/portfolio", icon: RoleStudentIcon, labelKey: "nav.portfolio", roles: ["student"], group: "students" },
  { href: "/dashboard/portfolio", icon: RoleStudentIcon, labelKey: "nav.childPortfolio", roles: ["guardian"], group: "students", editions: ["school"] },
  { href: "/dashboard/portfolio", icon: RoleStudentIcon, labelKey: "nav.portfolios", roles: ["subject_teacher", "class_teacher", "principal", "office"], group: "students", types: ["dept_head", "programme_coord", "advisor", "dean", "exams_head"] },
  // Office editing of student records, opened from Students.
  { href: "/dashboard/students/manage", labelKey: "nav.studentRecords", roles: ["office"], group: "students", menu: false, types: ["main_admin", "erp_coordinator"] },

  // Settings: one entry in the menu; its sections are listed inside Settings.
  // the IT area (0970-0972): Issues, "why can't they see it", tickets to Eternity. The IT coordinator, the head and the main admin
  // (the database decides; the page shows "this is for the IT coordinator" to anyone else who opens it)
  { href: "/dashboard/it", icon: ManageIcon, labelKey: "nav.it", roles: ["principal", "management"], group: "settings", types: ["erp_coordinator", "head"] },
  { href: "/dashboard/it/check", labelKey: "nav.it", roles: ["principal", "management"], group: "settings", menu: false, types: ["erp_coordinator", "head"] },
  { href: "/dashboard/it/tickets", labelKey: "nav.it", roles: ["principal", "management"], group: "settings", menu: false, types: ["erp_coordinator", "head"] },
  { href: "/dashboard/it/gateways", labelKey: "nav.it", roles: [], group: "settings", menu: false, types: ["erp_coordinator"] },
  { href: "/dashboard/it/tickets/new", labelKey: "nav.it", roles: ["principal", "management"], group: "settings", menu: false, types: ["erp_coordinator", "head"] },
  { href: "/dashboard/settings", icon: ManageIcon, labelKey: "nav.settings", roles: ["office", "principal"], group: "settings", types: ["main_admin", "erp_coordinator", "exams_head", "exams_deputy", "exams_staff", "transport_head", "finance_head"] },
  { href: "/dashboard/settings/institution", icon: ManageIcon, labelKey: "settings.institution", roles: ["office"], group: "settings", types: ["main_admin", "erp_coordinator"] },
  { href: "/dashboard/settings/programmes", icon: ManageIcon, labelKey: "settings.programmes", roles: ["office", "principal"], group: "settings", editions: ["college", "university"], types: ["main_admin", "erp_coordinator"] },
  { href: "/dashboard/settings/positions", icon: ManageIcon, labelKey: "settings.positions", roles: ["office", "principal"], group: "settings", editions: ["college", "university"], types: ["main_admin", "erp_coordinator"] },
  { href: "/dashboard/settings/exam-areas", labelKey: "settings.examAreas", roles: ["office", "principal"], group: "settings", menu: false, types: ["exams_head", "exams_deputy", "exams_staff"] },
  { href: "/dashboard/settings/attendance-rules", labelKey: "settings.attendanceRules", roles: ["office", "principal"], group: "settings", menu: false, editions: ["college", "university"] , types: ["exams_head", "exams_deputy", "exams_staff"] },
  { href: "/dashboard/settings/evaluation", labelKey: "settings.evaluation", roles: ["office", "principal"], group: "settings", menu: false, editions: ["college", "university"] , types: ["exams_head", "exams_deputy"] },
  { href: "/dashboard/settings/classes", icon: ManageIcon, labelKey: "settings.classes", roles: ["office"], group: "settings", types: ["main_admin", "erp_coordinator"] },
  { href: "/dashboard/settings/teachers", icon: ManageIcon, labelKey: "settings.teachers", roles: ["office"], group: "settings", types: ["main_admin", "erp_coordinator"] },
  { href: "/dashboard/settings/exams", icon: ManageIcon, labelKey: "settings.exams", roles: ["office"], group: "settings", types: ["erp_coordinator"] },
  { href: "/dashboard/settings/fees", icon: ManageIcon, labelKey: "settings.fees", roles: ["office"], module: "fees", group: "settings", types: ["main_admin", "erp_coordinator"] },
  { href: "/dashboard/settings/transport", labelKey: "settings.transport", roles: ["office"], module: "transport", group: "settings", menu: false, types: ["transport_head"] },
  { href: "/dashboard/settings/access", icon: ManageIcon, labelKey: "settings.access", roles: ["office"], group: "settings", types: ["main_admin", "erp_coordinator"] },
  { types: ["finance_head"], href: "/dashboard/settings/payments", labelKey: "settings.payments", roles: ["office"], module: "fees", group: "settings", menu: false },
  { href: "/dashboard/settings/messages", icon: ManageIcon, labelKey: "settings.messages", roles: ["office", "principal"], group: "settings" },
  { href: "/dashboard/settings/files", icon: ManageIcon, labelKey: "settings.files", roles: ["office", "principal"], group: "settings", types: ["erp_coordinator"] },
  { href: "/dashboard/settings/student-menu", labelKey: "settings.studentMenu", roles: ["office", "principal"], group: "settings", menu: false, editions: ["school"], types: ["erp_coordinator"] },
  { href: "/dashboard/settings/sign-in", icon: ManageIcon, labelKey: "settings.signIn", roles: ["office", "principal"], group: "settings", types: ["main_admin", "erp_coordinator"] },
  { href: "/dashboard/settings/talk", labelKey: "settings.talk", roles: ["office", "principal"], group: "settings", menu: false, editions: ["college", "university"] },
  // the institution's own address for CampusTwin (0901): colleges and universities; schools only once the team switches it on
  // (Settings hides it for schools without that, src/app/dashboard/settings/sections.ts); only the main admin changes it
  // the institution's official email domains (0988): the main admin and the IT coordinator
  { href: "/dashboard/settings/official-email", labelKey: "settings.officialEmail", roles: ["office", "principal"], group: "settings", menu: false, types: ["main_admin", "erp_coordinator"] },
  { href: "/dashboard/settings/web-address", labelKey: "settings.webAddress", roles: ["office", "principal"], group: "settings", menu: false },
  // closing the institution (0930): only the account's main admin sees it (sections.ts asks the database)
  { href: "/dashboard/settings/close-institution", labelKey: "settings.closeInstitution", roles: ["office", "principal", "management"], group: "settings", menu: false },
  { href: "/dashboard/settings/admin", labelKey: "settings.admin", roles: ["office", "principal"], group: "settings", menu: false },
  { href: "/dashboard/settings/access-log", labelKey: "settings.accessLog", roles: ["office", "principal"], group: "settings", menu: false, types: ["erp_coordinator"] },
  { href: "/dashboard/settings/support", labelKey: "settings.support", roles: ["office", "principal"], group: "settings", menu: false, types: ["main_admin", "erp_coordinator"] },
  // data import, parent sign-up codes, open API and webhooks (CT-E 0510-0513)
  { href: "/dashboard/settings/import", labelKey: "settings.dataImport", roles: ["office", "principal"], group: "settings", menu: false, types: ["main_admin", "erp_coordinator", "finance_head", "librarian", "transport_head", "exams_head", "exams_deputy"] },
  { href: "/dashboard/settings/parent-codes", labelKey: "settings.parentCodes", roles: ["office", "principal"], group: "settings", menu: false, types: ["main_admin", "erp_coordinator"] },
  { href: "/dashboard/settings/developer", labelKey: "settings.developer", roles: ["principal"], group: "settings", menu: false, types: ["erp_coordinator", "head"] },
  // links with the institution's other Eternity products (LINK-A 0563)
  { href: "/dashboard/settings/linked", labelKey: "settings.linked", roles: ["principal"], group: "settings", menu: false, types: ["erp_coordinator", "head"] },

  // Opened from elsewhere, not listed in the menu.
  { href: "/dashboard/notifications", labelKey: "nav.notifications", roles: [...ALL, "support"], group: "home", menu: false },
  { href: "/dashboard/search", labelKey: "nav.search", roles: [...ALL, "support"], group: "home", menu: false },
  { href: "/dashboard/feedback", labelKey: "nav.feedback", roles: ["class_teacher", "principal"], group: "home", menu: false },
  { href: "/dashboard/feedback", labelKey: "nav.feedback", roles: ["guardian"], group: "home", menu: false, editions: ["school"] },
];
