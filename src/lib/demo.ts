// Demo accounts (made-up people on the sample institutions). Their password is a
// deployment secret (DEMO_PASSWORD) used only on the server; see
// src/app/login/actions.ts. Each lands in a DB-scoped view (RLS enforces the
// rest), and 0255 stops demo accounts changing sensitive settings.
// Accounts are created by scripts/demo-higher-ed.mjs (removed by demo-higher-ed-remove.mjs).

export type DemoGroup = "Leadership" | "Administration" | "Exams" | "Academic" | "Campus life" | "Transport" | "Operations" | "Students & parents";
export const DEMO_GROUPS: DemoGroup[] = ["Leadership", "Administration", "Exams", "Academic", "Campus life", "Transport", "Operations", "Students & parents"];
export type DemoAccount = { email: string; label: string; group: DemoGroup; note?: string };

// Demo School (snm). One teacher = one unified portal; the class teacher and a
// plain subject teacher are shown separately so both views can be tried.
const SCHOOL: DemoAccount[] = [
  { email: "management@kv.demo", label: "Management (Head)", group: "Leadership", note: "Founder / chairman view of the whole school" },
  { email: "principal@kv.demo", label: "Principal", group: "Leadership", note: "Academics and discipline" },
  { email: "office@kv.demo", label: "Office / Admin", group: "Administration", note: "Fees, admissions, records" },
  { email: "erp@kv.demo", label: "ERP Coordinator", group: "Administration", note: "Logins, records, classes, allotments, calendar" },
  { email: "classteacher@kv.demo", label: "Class teacher", group: "Academic", note: "Class teacher VIII-A + Science elsewhere" },
  { email: "teacher@kv.demo", label: "Subject teacher", group: "Academic" },
  { email: "nurse@kv.demo", label: "School Nurse", group: "Campus life", note: "Health room, medical records, care plans" },
  { email: "transport@kv.demo", label: "Transport In-charge", group: "Transport", note: "Buses, routes, riders, live tracking" },
  { email: "conductor@kv.demo", label: "Bus conductor", group: "Transport", note: "BUS-03, Route R3" },
  { email: "student@kv.demo", label: "Student", group: "Students & parents", note: "Class VIII-A" },
  { email: "parent@kv.demo", label: "Parent / Guardian", group: "Students & parents", note: "Two children" },
];

// Westbridge University, signing in on its North Campus. University-level
// positions (VC, Registrar, Controller of Examinations, ...) see every campus.
const W = (local: string) => `${local}@westbridge.kv.demo`;
const WESTBRIDGE: DemoAccount[] = [
  { email: W("chancellor"), label: "Chancellor", group: "Leadership", note: "Governing, all campuses (view only)" },
  { email: W("vc"), label: "Vice Chancellor", group: "Leadership", note: "University head, all campuses" },
  { email: W("provc"), label: "Pro Vice Chancellor", group: "Leadership" },
  { email: W("director"), label: "Director (North Campus)", group: "Leadership", note: "Campus head" },
  { email: W("registrar"), label: "Registrar", group: "Administration" },
  { email: W("finance"), label: "Finance Officer", group: "Administration" },
  { email: W("office"), label: "Office Assistant", group: "Administration" },
  { email: W("admissions"), label: "Admissions Officer", group: "Administration" },
  { email: W("erp"), label: "ERP Coordinator", group: "Administration", note: "Logins, records, classes, allotments, calendar" },
  { email: W("coe"), label: "Controller of Examinations", group: "Exams" },
  { email: W("dycoe"), label: "Deputy Controller of Examinations", group: "Exams" },
  { email: W("examsupt"), label: "Exam Section Superintendent", group: "Exams" },
  { email: W("confidential"), label: "Confidential Officer", group: "Exams" },
  { email: W("examiner"), label: "Examiner", group: "Exams" },
  { email: W("moderator"), label: "Moderator", group: "Exams" },
  { email: W("chiefsupt"), label: "Chief Superintendent (Exams)", group: "Exams" },
  { email: W("invigilator"), label: "Invigilator", group: "Exams" },
  { email: W("reval"), label: "Revaluation Officer", group: "Exams" },
  { email: W("deanacad"), label: "Dean (Academics)", group: "Academic" },
  { email: W("dean"), label: "Dean (School of Engineering)", group: "Academic" },
  { email: W("hod"), label: "Head of Department", group: "Academic" },
  { email: W("progcoord"), label: "Programme Coordinator", group: "Academic" },
  { email: W("professor"), label: "Professor (faculty)", group: "Academic" },
  { email: W("classadvisor"), label: "Class Advisor", group: "Academic" },
  { email: W("mentor"), label: "Mentor", group: "Academic", note: "Has mentees" },
  { email: W("classteacher"), label: "Section in-charge", group: "Academic", note: "Class teacher of a section" },
  { email: W("deanstudents"), label: "Dean of Students", group: "Campus life" },
  { email: W("warden"), label: "Warden", group: "Campus life" },
  { email: W("librarian"), label: "Librarian", group: "Campus life" },
  { email: W("student"), label: "Student", group: "Students & parents" },
  { email: W("graduate"), label: "Graduating student", group: "Students & parents", note: "Degree audit, clearance, convocation" },
  { email: W("transport"), label: "Transport Manager", group: "Transport", note: "Buses, routes, riders, live tracking" },
  { email: W("conductor"), label: "Bus conductor", group: "Transport", note: "WB-BUS-01, Route N1" },
  { email: W("driver2"), label: "Bus driver", group: "Transport", note: "WB-BUS-02, Route N2" },
  { email: W("parent"), label: "Parent", group: "Students & parents", note: "Child rides bus N1" },
  // Eternity Operations staff (scripts/demo-ops.mjs): their desks open in Operations; CampusTwin shows an "Operations" link
  { email: W("ops-head"), label: "Operations Head", group: "Operations", note: "Every hostel, mess, library, gate and store" },
  { email: W("chiefwarden"), label: "Chief Warden", group: "Operations", note: "All hostels" },
  { email: W("warden-a"), label: "Warden, Boys Hostel A", group: "Operations", note: "Only Hostel A" },
  { email: W("warden-b"), label: "Warden, Boys Hostel B", group: "Operations", note: "Only Hostel B" },
  { email: W("messmanager"), label: "Mess Manager", group: "Operations", note: "Central Mess" },
  { email: W("librarian-main"), label: "Chief Librarian", group: "Operations", note: "All library branches" },
  { email: W("librarian-branch"), label: "Branch Librarian", group: "Operations", note: "Engineering Branch Library only" },
  { email: W("transport-head"), label: "Transport Head (Operations)", group: "Operations" },
  { email: W("frontdesk"), label: "Front Desk Officer", group: "Operations", note: "Reception" },
  { email: W("gatekeeper"), label: "Gatekeeper", group: "Operations", note: "Main Gate" },
  { email: W("stores"), label: "Stores Keeper", group: "Operations", note: "Central Store" },
  { email: W("facilities"), label: "Facilities Manager", group: "Operations" },
  { email: W("technician"), label: "Maintenance Technician", group: "Operations", note: "Academic Block" },
];

// Meridian Institute of Technology (a standalone college).
const M = (local: string) => `${local}@meridian.kv.demo`;
const MERIDIAN: DemoAccount[] = [
  { email: M("chairman"), label: "Chairman", group: "Leadership", note: "Governing (view only)" },
  { email: M("principal"), label: "Principal", group: "Leadership", note: "College head" },
  { email: M("viceprincipal"), label: "Vice Principal", group: "Leadership" },
  { email: M("officesupt"), label: "Office Superintendent", group: "Administration", note: "Registrar's work" },
  { email: M("accounts"), label: "Accounts Officer", group: "Administration" },
  { email: M("office"), label: "Office Assistant", group: "Administration" },
  { email: M("admissions"), label: "Admissions Officer", group: "Administration" },
  { email: M("erp"), label: "ERP Coordinator", group: "Administration", note: "Logins, records, classes, allotments, calendar" },
  { email: M("coe"), label: "Controller of Examinations", group: "Exams" },
  { email: M("dycoe"), label: "Deputy Controller of Examinations", group: "Exams" },
  { email: M("examsupt"), label: "Exam Section Superintendent", group: "Exams" },
  { email: M("confidential"), label: "Confidential Officer", group: "Exams" },
  { email: M("examiner"), label: "Examiner", group: "Exams" },
  { email: M("moderator"), label: "Moderator", group: "Exams" },
  { email: M("chiefsupt"), label: "Chief Superintendent (Exams)", group: "Exams" },
  { email: M("invigilator"), label: "Invigilator", group: "Exams" },
  { email: M("reval"), label: "Revaluation Officer", group: "Exams" },
  { email: M("dean"), label: "Dean", group: "Academic" },
  { email: M("hod"), label: "Head of Department", group: "Academic" },
  { email: M("progcoord"), label: "Programme Coordinator", group: "Academic" },
  { email: M("iqac"), label: "IQAC Coordinator", group: "Academic", note: "NAAC, NBA, NIRF and course outcomes" },
  { email: M("professor"), label: "Professor (faculty)", group: "Academic" },
  { email: M("classadvisor"), label: "Class Advisor", group: "Academic" },
  { email: M("mentor"), label: "Mentor", group: "Academic", note: "Has mentees" },
  { email: M("classteacher"), label: "Section in-charge", group: "Academic", note: "Class teacher of a section" },
  { email: M("deanstudents"), label: "Dean of Students", group: "Campus life" },
  { email: M("warden"), label: "Warden", group: "Campus life" },
  { email: M("librarian"), label: "Librarian", group: "Campus life" },
  { email: M("student"), label: "Student", group: "Students & parents" },
  { email: M("transport"), label: "Transport Manager", group: "Transport", note: "Buses, routes, riders, live tracking" },
  { email: M("conductor"), label: "Bus conductor", group: "Transport", note: "MIT-BUS-01, Route M1" },
  { email: M("driver2"), label: "Bus driver", group: "Transport", note: "MIT-BUS-02, Route M2" },
  { email: M("parent"), label: "Parent", group: "Students & parents", note: "Child rides bus M1" },
];

const BY_SLUG: Record<string, DemoAccount[]> = {
  snm: SCHOOL,
  "westbridge-north": WESTBRIDGE,
  meridian: MERIDIAN,
};

/** The demo buttons an institution's sign-in page shows (none for others). */
export function demoAccountsFor(slug: string | null | undefined): DemoAccount[] {
  return (slug && BY_SLUG[slug]) || [];
}

// TALK forums: a student, a faculty member and a moderator of that forum.
const BY_TALK_HOST: Record<string, DemoAccount[]> = {
  talkwestbridge: [
    { email: W("student"), label: "Student", group: "Students & parents" },
    { email: W("professor"), label: "Faculty", group: "Academic", note: "Teaches courses" },
    { email: W("classteacher"), label: "Section in-charge", group: "Academic", note: "Looks after one section" },
    { email: W("hod"), label: "Moderator (Head of Department)", group: "Academic" },
  ],
  talkmit: [
    { email: M("student"), label: "Student", group: "Students & parents" },
    { email: M("professor"), label: "Faculty", group: "Academic" },
    { email: M("hod"), label: "Moderator (Head of Department)", group: "Academic" },
  ],
};
export function talkDemoAccountsFor(label: string | null | undefined): DemoAccount[] {
  return (label && BY_TALK_HOST[label]) || [];
}

/** Kept for older imports: the Demo School list. */
export const DEMO_ACCOUNTS = SCHOOL;
