// What the top-bar search knows without asking the server: the pages in this person's own menu, and the jobs they can do
// ("Add a student", "Pay fees"), each with the words people actually type (Indian school and college words, short forms,
// common misspellings, a few Hindi words). Pages come from the same menu the shell draws, and every job is checked with the
// same rule the page applies (canOpen), so nothing here ever leads to "You don't have access".
import type { Edition } from "@/core/edition";
import { canOpen, type NavRole } from "@/lib/nav";
import type { IconName } from "@/ui/icon";

export type SearchEntry = { id: string; kind: "do" | "go"; title: string; hint: string; href: string; words: string[]; icon: IconName; newTab?: boolean };

export type SearchPageItem = { href: string; title: string; section: string; external?: string | null };
export type SearchWho = { role: NavRole; types: string[]; modules?: Record<string, boolean>; edition: Edition; hidden: string[]; opsHref: string | null };

// words for a page that its menu label doesn't contain
const PAGE_WORDS: Record<string, string> = {
  "": "home|dashboard|start",
  "health-room": "medical|nurse|sick room|medicine",
  health: "medical|health record|doctor",
  transport: "bus|van|route|driver|vahan|bus stop|conductor",
  "transport/riders": "bus students|bus list|van students",
  progress: "marks|grades|performance|result|parinam",
  courses: "subjects|course registration|credits|semester|sem|electives|mooc",
  discuss: "discussion|forum|questions",
  lectures: "attendance|attendence|upasthiti|topics covered|lecture plan",
  relaxations: "attendance exemption|condonation|shortage",
  supplementary: "backlog|atkt|kt|arrear|re exam|compartment",
  revaluation: "rechecking|recheck|re evaluation|answer sheet copy",
  workload: "teaching load|periods per teacher",
  "exam-cell": "controller of examinations|coe|exam section|pariksha",
  seating: "seat plan|exam hall|room allotment",
  scripts: "answer sheets|valuation|evaluation|copies",
  "question-papers": "paper setting|question bank",
  invigilation: "exam duty",
  transcripts: "grade card|consolidated marksheet|degree",
  graduation: "convocation|degree|no dues|clearance|migration certificate",
  projects: "final year project|viva|dissertation|thesis|guide",
  "certification-courses": "certificate course|value added course|add on course",
  accreditation: "naac|nirf|nba|iqac|ssr|aqar",
  outcomes: "course outcomes|co po|obe",
  research: "publications|papers|journal|patent|funded project|consultancy|phd scholar|doi|award",
  "outcomes/surveys": "exit survey|course survey",
  "course-feedback": "teacher rating|faculty feedback",
  returns: "aishe|university returns|reports to university",
  results: "result|marksheet|mark sheet|marks|grade|sgpa|cgpa|parinam|semester result|backlog|atkt",
  "exam-timetable": "date sheet|datesheet|hall ticket|admit card|exam dates|exam schedule|pariksha|practical",
  attendance: "attendence|atendance|attandance|upasthiti|present|absent|register|hazri",
  schedule: "timetable|time table|periods|routine|classes today",
  tests: "class test|quiz|online exam|unit test|pariksha|viva|practical",
  lessons: "syllabus|lesson plan|topics covered|diary",
  marks: "enter marks|internal marks|cia|practical marks|viva marks|marksheet|mark sheet|gradebook",
  students: "student list|roll no|roll number|admission no|class list|pupil|vidyarthi",
  twin: "ai|assistant",
  talk: "forum|community",
  announcements: "notice|notices|circular|circulars|message|suchna|announcement|ptm|parent teacher meeting",
  forms: "survey|consent|form",
  calendar: "holiday|holidays|events|ptm|parent teacher meeting|vacation|chutti",
  contacts: "phone|contact|help|who to ask|who to contact|number|email",
  activity: "history|log|what i did",
  reports: "report|monthly report|statistics",
  fees: "fee|dues|payment|challan|receipt|shulk|fees|concession|fine|installment|pay",
  scholarships: "scholarship|concession|fee waiver|freeship",
  library: "book|books|book issue|issue a book|return book|opac|pustakalaya|librarian",
  homework: "hw|assignment|assignments|home work|grih karya",
  hr: "my leave|leave application|apply leave|salary|payslip|staff leave|chutti",
  leave: "leave application|absence|absent|sick leave|chutti|medical leave",
  substitutions: "substitute teacher|arrangement|proxy|free period",
  "front-desk": "visitor|visitors|gate pass|enquiry|reception|pick up",
  hostel: "mess|room|warden|outpass|out pass|food menu",
  inventory: "stock|store|items",
  purchase: "indent|buy|requisition|purchase order",
  "gate-scan": "gate|scan id|entry exit|qr",
  discipline: "incident|complaint|behaviour",
  allotments: "subject allotment|class teacher|assign teacher|who teaches",
  promotion: "new year|promote|next class|passed out|tc|transfer certificate|leaving certificate",
  details: "profile|my details|address|apaar|apaar id|udise",
  "new-request": "apply|request|application",
  "id-card": "identity card|icard|id",
  portfolio: "achievements|resume|cv|activities",
  facilities: "room booking|hall booking|repair|maintenance|complaint",
  overview: "institution overview|numbers",
  requests: "request inbox|applications|certificate requests",
  "my-requests": "request|application|ask the office",
  grievances: "grievance|complaint|problem|shikayat",
  certificates: "certificate|bonafide|tc|transfer certificate|lc|slc|leaving certificate|school leaving certificate|cc|character certificate|migration certificate|fee certificate|no dues|clearance",
  "report-cards": "report card|marksheet|mark sheet|result|marks|parinam|cbse|grade card",
  it: "it issues|tickets|support|login problem",
  settings: "setup|set up|configuration",
  "settings/institution": "school details|college details|logo|address|udise|udise code|cbse affiliation",
  "settings/programmes": "programme|course|department|branch",
  "settings/positions": "roles|hod|dean|principal",
  "settings/classes": "class|section|subject|add class|add section",
  "settings/teachers": "staff|teacher|add teacher|add staff|employee",
  "settings/exams": "exam|term|assessment|create exam|unit test",
  "settings/fees": "fee structure|fee heads|late fine",
  "settings/access": "login|give access|parent login|student login|password",
  "settings/messages": "sms|whatsapp|email messages",
  "settings/files": "file storage|uploads",
  "settings/sign-in": "google sign in|login domain|password|pin",
};

const slug = (href: string) => href.replace(/^\/dashboard\/?/, "").split(/[?#]/)[0];
export const PAGE_ICON: Record<string, IconName> = {
  "": "house", students: "users", "students/manage": "users", fees: "receipt", scholarships: "receipt", attendance: "user-check", lectures: "user-check",
  marks: "pencil-simple", results: "chart-bar", "report-cards": "file-text", progress: "chart-bar", reports: "file-text", homework: "notebook",
  announcements: "bell", calendar: "calendar-dots", schedule: "clock", "exam-timetable": "exam", tests: "exam", "exam-cell": "exam", seating: "exam",
  leave: "calendar-minus", hr: "calendar-minus", library: "books", transport: "bus", "transport/riders": "bus", hostel: "buildings",
  facilities: "buildings", contacts: "phone", certificates: "certificate", "certification-courses": "certificate", "id-card": "identification-card",
  "gate-scan": "identification-card", health: "first-aid", "health-room": "first-aid", "front-desk": "first-aid", settings: "gear", it: "gear",
  grievances: "chat-text", talk: "chat-text", discuss: "chat-text", "my-requests": "paper-plane-tilt", requests: "paper-plane-tilt",
  "new-request": "paper-plane-tilt", "settings/teachers": "chalkboard-teacher", "settings/classes": "chalkboard", allotments: "chalkboard-teacher",
  graduation: "graduation-cap", transcripts: "graduation-cap", promotion: "graduation-cap", details: "user", portfolio: "user",
};
export const iconFor = (href: string): IconName => PAGE_ICON[slug(href)] ?? "file-text";

/** Everything findable for this person: the jobs first, then their pages. `pages` is their menu as the shell draws it. */
export function buildIndex(who: SearchWho, pages: SearchPageItem[]): SearchEntry[] {
  const { role, types, modules, edition } = who;
  const he = edition === "college" || edition === "university";
  const hidden = new Set(who.hidden);
  const family = role === "student" || role === "guardian";
  const parent = role === "guardian";
  const office = role === "office";
  const head = role === "principal";
  const teacher = role === "class_teacher" || role === "subject_teacher";
  const writes = role !== "management"; // management reads only
  const has = (...t: string[]) => t.some((x) => types.includes(x));
  const setUp = writes && (office || has("main_admin", "erp_coordinator"));
  const can = (p: string) => canOpen(role, `/dashboard/${p}`, modules, edition, types) && !hidden.has(`/dashboard/${p}`);
  const sectionOfPage = new Map(pages.map((p) => [slug(p.href), p.section]));

  const out: SearchEntry[] = [];
  const add = (ok: boolean, id: string, title: string, path: string, words: string, icon: IconName, where?: string) => {
    if (!ok || out.some((e) => e.id === id)) return;
    const href = /^(https:|\/pin|\/devices)/.test(path) ? path : `/dashboard/${path}`;
    const section = where ?? sectionOfPage.get(slug(href));
    out.push({ id, kind: "do", title, href, words: words.split("|"), icon, hint: section ? `${section} > ${title}` : title });
  };

  // students
  add(setUp && can("students/manage"), "add-student", "Add a student", "students/manage?add=1",
    "add student|new student|new admission|admit a student|register student|enrol student|add pupil|admission form", "plus", "Students");
  add(setUp && can("students/manage"), "upload-students", "Upload a list of students", "students/manage?view=upload",
    "import students|bulk upload students|excel students|add many students", "upload-simple", "Students");
  add(writes && office && can("students/manage"), "id-cards", "Print ID cards", "students/manage?view=files",
    "id card|icard|identity card|print id|student cards", "identification-card", "Students");
  add(writes && office && can("students/manage"), "udise", "UDISE+ and APAAR details", "students/manage?view=files",
    "udise|udise plus|apaar|apaar id|cbse data|student data download", "download-simple", "Students");
  add(writes && office && can("students/manage"), "certificate", "TC and certificates", "students/manage?view=left",
    "certificate|issue certificate|tc|transfer certificate|lc|slc|leaving certificate|school leaving certificate|cc|character certificate|bonafide|migration certificate|student leaving|student left", "certificate", "Students");

  // fees
  const takes = writes && (office || has("finance_head")) && can("fees");
  add(takes, "collect-fees", "Collect fees", "fees?view=collect", "collect fee|take fees|fee payment|receive fees|fee counter|challan|shulk|pay fee|cash|concession", "receipt", "Fees");
  add(takes, "fee-receipts", "Fee receipts", "fees?view=receipts", "fee receipt|download receipt|print receipt|challan", "printer", "Fees");
  add(takes, "fee-dues", "See fee dues", "fees?view=dues", "dues|pending fees|defaulters|unpaid|fee reminder|shulk", "warning-circle", "Fees");
  add(family && can("fees"), "pay-fees", "Pay fees", "fees", "pay fee|fee payment|online payment|dues|challan|shulk|fees due|installment", "receipt", "Fees");
  add(family && can("fees"), "my-receipt", "Download fee receipt", "fees", "fee receipt|receipt|payment proof|challan|download receipt", "download-simple", "Fees");

  // attendance and marks
  const att = he && can("lectures") ? "lectures" : "attendance";
  const attWords = "attendance|attendence|atendance|upasthiti|hazri|present absent|roll call|register|mark attendance for a class";
  add((role === "class_teacher" || (he && role === "subject_teacher")) && can(att), "take-attendance", "Take attendance", att,
    `take attendance|mark attendance|${attWords}`, "user-check", "Attendance");
  add(!family && !out.some((e) => e.id === "take-attendance") && can(att), "see-attendance", "See class attendance", att,
    `take attendance|mark attendance|${attWords}`, "user-check", "Attendance");
  add(family && can(att), "my-attendance", parent ? "See attendance" : "See my attendance", att, `${attWords}|shortage`, "user-check", "Attendance");
  add((teacher || (office && he)) && writes && can("marks"), "enter-marks", "Enter marks", "marks",
    "enter marks|add marks|marks entry|internal marks|cia|practical marks|viva marks|result entry|marksheet|mark sheet", "pencil-simple", "Marks");
  add(head && !he && can("marks"), "approve-marks", "Approve marks", "marks", "release results|publish marks|marks approval|result", "check-circle", "Marks");
  add(writes && !family && can("settings/exams"), "create-exam", "Create an exam", "settings/exams",
    "new exam|add exam|unit test|term exam|half yearly|annual exam|assessment|pariksha|date sheet", "exam", "Settings");
  add(family && can("report-cards"), "report-card", "See report card", "report-cards", "report card|marksheet|mark sheet|result|marks|parinam|grade", "file-text", "Exams");
  add(family && !can("report-cards") && can("results"), "report-card", "See results", "results",
    "report card|marksheet|mark sheet|result|marks|parinam|sgpa|cgpa|semester result|backlog|atkt", "chart-bar", "Exams");
  add(family && can("exam-timetable"), "admit-card", he ? "Download hall ticket" : "Download admit card", "exam-timetable",
    "admit card|hall ticket|exam roll number|date sheet|exam dates|pariksha", "download-simple", "Exams");
  add(!family && can("exam-timetable"), "date-sheet", "Date sheet and admit cards", "exam-timetable",
    "admit card|hall ticket|date sheet|exam timetable|exam dates", "exam", "Exams");

  // class work and messages
  add(teacher && can("homework"), "set-homework", he ? "Set an assignment" : "Set homework", "homework?add=1",
    "set homework|give homework|add homework|hw|assignment|home work", "notebook", "Homework");
  add(family && can("homework"), "see-homework", he ? "See assignments" : "See homework", "homework", "homework|hw|assignment|home work", "notebook", "Homework");
  add(writes && (office || head || teacher) && can("announcements"), "post-notice", "Post a notice", "announcements#new-notice",
    "new notice|send notice|circular|announcement|message parents|ptm|parent teacher meeting|suchna", "bell", "Notices");

  // leave
  add(family && can("leave"), "apply-leave", "Apply for leave", "leave", "apply leave|leave application|absent|sick|medical leave|chutti", "calendar-minus", "Leave");
  add(!family && can("hr"), "apply-leave", "Apply for leave", "hr", "apply leave|my leave|leave application|casual leave|sick leave|chutti", "calendar-minus", "Staff");
  add(teacher && can("leave"), "student-leave", "Student leave requests", "leave", "leave application|approve leave|student leave", "calendar-minus", "Students");

  // set-up
  add(writes && can("settings/teachers"), "add-staff", he ? "Add faculty or staff" : "Add a teacher or staff", "settings/teachers?add=1",
    "add teacher|new teacher|add staff|new staff|add faculty|employee|shikshak", "plus", "Settings");
  add(writes && can("settings/classes"), "add-class", "Add a class", "settings/classes?add=1", "new class|add section|add subject|create class", "plus", "Settings");

  // requests
  add(family && can("certificates"), "ask-certificate", "Ask for a certificate", "certificates?add=1",
    "certificate|apply certificate|tc|transfer certificate|lc|slc|leaving certificate|cc|character certificate|bonafide|migration certificate|fee certificate", "certificate", "Certificates");
  add(writes && can("my-requests"), "raise-request", "Raise a request", "my-requests?add=1", "raise request|ask the office|application|apply|help", "paper-plane-tilt", "Requests");
  add(family && !can("my-requests") && can("new-request"), "raise-request", "Raise a request", "new-request", "raise request|ask the office|application|apply", "paper-plane-tilt", "Requests");
  add(can("grievances"), "grievance", "Raise a grievance", "grievances", "grievance|complaint|problem|shikayat", "chat-text", "Requests");
  add(can("id-card"), "my-id", parent ? "Child's ID card" : "My ID card", "id-card", "id card|icard|identity card", "identification-card", "Profile");
  add(can("contacts"), "contacts", "Who to contact", "contacts", "contact|phone number|help|office number|who to ask", "phone", "Help");

  // the person's own sign-in
  add(true, "pin", "Change my PIN", "/pin/set", "pin|password|set pin|forgot pin|change password|login", "lock", "My account");
  add(true, "devices", "My devices", "/devices", "devices|signed in phones|sign out everywhere|security", "phone", "My account");

  for (const p of pages) {
    const s = slug(p.href);
    out.push({
      id: `go:${p.href}`, kind: "go", title: p.title, hint: p.section && p.section !== p.title ? `${p.section} > ${p.title}` : p.title,
      href: p.external || p.href, newTab: !!p.external, icon: PAGE_ICON[s] ?? "file-text",
      words: [...(PAGE_WORDS[s]?.split("|") ?? []), ...(s ? [s.replace(/[/-]/g, " ")] : [])],
    });
  }
  if (who.opsHref) out.push({ id: "go:ops", kind: "go", title: "Operations", hint: "Eternity Operations", href: who.opsHref, icon: "buildings",
    words: ["hostel", "mess", "bus", "van", "transport", "library", "book issue", "gate pass", "front desk", "store"] });
  return out;
}

// what to show before anything is typed, most used first
const SUGGEST: Record<string, string[]> = {
  office: ["collect-fees", "add-student", "certificate", "take-attendance", "see-attendance", "post-notice", "id-cards", "add-staff"],
  principal: ["see-attendance", "post-notice", "approve-marks", "apply-leave", "date-sheet", "contacts"],
  class_teacher: ["take-attendance", "set-homework", "enter-marks", "post-notice", "apply-leave", "see-attendance"],
  subject_teacher: ["take-attendance", "set-homework", "enter-marks", "post-notice", "apply-leave", "see-attendance"],
  student: ["report-card", "see-homework", "my-attendance", "apply-leave", "admit-card", "pay-fees", "ask-certificate"],
  guardian: ["pay-fees", "report-card", "apply-leave", "see-homework", "my-attendance", "ask-certificate"],
};
export function suggested(role: NavRole, index: SearchEntry[]): SearchEntry[] {
  const first = (SUGGEST[role] ?? []).map((id) => index.find((e) => e.id === id)).filter((e): e is SearchEntry => !!e);
  const rest = index.filter((e) => e.kind === "do" && !first.includes(e) && !["pin", "devices"].includes(e.id));
  return [...first, ...rest].slice(0, 6);
}
