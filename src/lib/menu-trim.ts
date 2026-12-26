import "server-only";
import type { Session } from "@/lib/session";
import type { MenuTrim } from "@/lib/nav";
import { linkdHidden } from "@/lib/linkd-menu";
import { seesOverview } from "@/lib/data/institution-overview";

// What a college or university person's side menu leaves out because it doesn't apply to them right now.
// The pages stay openable (links from dashboards keep working); only the menu gets shorter.
// Schools are unchanged.

type Facts = { exam_cell: boolean; setter: boolean; duty: boolean; scripts: boolean; rider: boolean; exam_mode?: "own" | "university" | "mixed" };
type Rpc = { rpc: (fn: string) => PromiseLike<{ data: unknown; error: unknown }> };

// the facts behind the menu, kept a minute per person in this Worker copy (they change rarely)
const cache = new Map<string, { at: number; value: Promise<Facts | null> }>();
function factsFor(key: string, supabase: Rpc): Promise<Facts | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const value = Promise.resolve(supabase.rpc("my_menu_facts")).then(({ data, error }) => (error ? null : (data as Facts)));
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 500) cache.delete(cache.keys().next().value as string);
  return value;
}

// the exam cell's working pages: the Controller of Examinations' office runs these
const EXAM_OPS = ["/dashboard/exam-cell", "/dashboard/seating", "/dashboard/question-papers", "/dashboard/scripts", "/dashboard/invigilation",
  "/dashboard/transcripts", "/dashboard/returns", "/dashboard/supplementary", "/dashboard/revaluation"];
const EXAM_TYPES = ["exams_head", "exams_deputy", "exams_staff", "confidential", "evaluator", "moderator", "exam_centre", "revaluation"];
// teaching pages a head or the office doesn't work in
const TEACHING = ["/dashboard/lessons", "/dashboard/homework", "/dashboard/tests", "/dashboard/discuss"];

// Every edition: staff screens that moved to Eternity Operations (0430) leave the menu for the people who work there
// (one "Operations" link replaces them, see the app shell); students without a hostel room have no Facilities job.
function opsHidden(session: Session): string[] {
  const h: string[] = [];
  if (session.role === "student" && !session.accessTypes.includes("hostel")) h.push("/dashboard/facilities");
  if (session.role !== "staff" || !session.opsAreas.length) return h;
  const area = (a: string) => session.opsAreas.includes(a);
  if (area("hostel")) h.push("/dashboard/hostel");
  if (area("transport")) h.push("/dashboard/transport", "/dashboard/transport/riders");
  // the library desk moves; a teacher keeps Library for their own books and the catalogue
  const desk = ["office", "principal", "management"].includes(session.staffRole ?? "") || session.accessTypes.includes("librarian");
  if (area("library") && desk) h.push("/dashboard/library");
  if (area("gate")) h.push("/dashboard/gate-scan");
  if (area("inventory")) h.push("/dashboard/inventory");
  return h;
}

const holds = new Map<string, { at: number; value: Promise<boolean> }>();
function holdsThings(key: string, supabase: Rpc): Promise<boolean> {
  const hit = holds.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const value = Promise.resolve(supabase.rpc("ops_has_things")).then(({ data, error }) => !error && data === true).catch(() => false);
  holds.set(key, { at: Date.now(), value });
  if (holds.size > 500) holds.delete(holds.keys().next().value as string);
  return value;
}

export async function menuTrim(session: Session, supabase: Rpc): Promise<MenuTrim> {
  let ops = [...opsHidden(session), ...(await linkdHidden(session, supabase as never))];
  // "Things given to me" sits on My requests: the line stays for staff who hold something, even without the Desk link
  if (session.role === "staff" && ops.includes("/dashboard/my-requests") && (await holdsThings(`${session.userId}:${session.schoolId}`, supabase))) {
    ops = ops.filter((h) => h !== "/dashboard/my-requests");
  }
  // the institution overview (LINK-E): management and the head only (not someone holding only a deputy head position)
  if (!seesOverview(session)) ops.push("/dashboard/overview");
  // the Promotion page takes a class teacher only for their own class this year: no class, no menu line
  if (session.navRole === "class_teacher" && !session.isClassTeacher && !session.accessTypes.some((t) => t === "exams_head" || t === "exams_deputy")) ops.push("/dashboard/promotion");
  if (!session.school.higherEd) return ops.length ? { hide: ops } : {};
  const role = session.navRole;
  const types = session.accessTypes;
  const has = (...t: string[]) => t.some((x) => types.includes(x));
  const needsFacts = ["principal", "office", "management", "subject_teacher", "class_teacher", "student", "guardian", "support"].includes(role);
  const f: Facts = (needsFacts ? await factsFor(`${session.userId}:${session.schoolId}`, supabase) : null)
    ?? { exam_cell: false, setter: false, duty: false, scripts: false, rider: true };
  const hide: string[] = [...ops];
  // doubts are part of each course's space in TALK (1080); the old page stays only where TALK has no address of its own
  if (session.school.talkHost) hide.push("/dashboard/discuss");

  if (role === "principal" || role === "office" || role === "management") {
    // with a Controller of Examinations' office here, the head and the office don't run exams (where there is none, the office still does)
    if (f.exam_cell && !has(...EXAM_TYPES)) hide.push(...EXAM_OPS, "/dashboard/marks");
    if (!session.teaches) hide.push(...TEACHING, "/dashboard/library");
    if (role === "office") hide.push("/dashboard/lectures", "/dashboard/progress", "/dashboard/workload");
    // the head of the institution oversees; the front office's daily desks aren't theirs
    if (role === "management") hide.push("/dashboard/front-desk", "/dashboard/inventory", "/dashboard/gate-scan", "/dashboard/transport/riders", "/dashboard/allotments");
  }
  if (role === "subject_teacher" || role === "class_teacher") {
    if (!f.setter && !has("confidential", "moderator", "exams_head", "exams_deputy", "exams_staff")) hide.push("/dashboard/question-papers");
    if (!f.duty && !has("exam_centre", "exams_head", "exams_deputy", "exams_staff")) hide.push("/dashboard/invigilation");
    if (!f.scripts && !has("evaluator", "confidential", "exams_head")) hide.push("/dashboard/scripts");
    if (!has("transport_head")) hide.push("/dashboard/transport");
  }
  if ((role === "student" || role === "guardian") && !f.rider) hide.push("/dashboard/transport");
  // an affiliated college (0942): the university sets the papers, codes and values the scripts and prints grade cards and
  // transcripts, so those screens leave everyone's menu (internal marks, results import and revaluation stay)
  if (f.exam_mode === "university") hide.push("/dashboard/question-papers", "/dashboard/scripts", "/dashboard/transcripts");

  // ---- overnight review (owner: "only what each role needs") ----
  const rename: Record<string, string> = {};
  // attendance exemptions are decided by the HoD / Dean / coordinator / exam cell, not by every teacher
  if ((role === "subject_teacher" || role === "class_teacher") && !has("dean", "dept_head", "programme_coord", "exams_head")) hide.push("/dashboard/relaxations");
  // the exam cell's own people: exam pages only (the attendance-shortage list sits with the exam timetable)
  if (role === "support" && has(...EXAM_TYPES) && !has("dean", "dept_head", "programme_coord")) hide.push("/dashboard/courses", "/dashboard/workload", "/dashboard/attendance");
  // the exam cell plans seating and invigilation on one page; "My invigilation duties" is for teachers on duty
  if (has("exams_head", "exams_deputy", "exams_staff")) hide.push("/dashboard/invigilation");
  // the Registrar runs records and certificates, not the front desk, store, gate or bus lists
  if (has("registrar")) hide.push("/dashboard/front-desk", "/dashboard/inventory", "/dashboard/gate-scan", "/dashboard/transport/riders");
  // the head of a college or university oversees: fee totals, hostel and transport are on the dashboard, not their desks
  if (role === "principal") hide.push("/dashboard/fees", "/dashboard/hostel", "/dashboard/transport", "/dashboard/transport/riders");
  if (role === "management") hide.push("/dashboard/library", "/dashboard/hostel");
  // college students and parents: one place for results (Results has grades, SGPA and CGPA)
  if (role === "student" || role === "guardian") hide.push("/dashboard/progress");
  if (role === "guardian") hide.push("/dashboard/courses");
  if (role === "student") {
    // per-course attendance (what exam eligibility counts) and the topics covered share one page, "Attendance and topics"
    // (attendance first, topics a tab away); the day register is a school idea
    hide.push("/dashboard/attendance", "/dashboard/lessons");
    rename["/dashboard/lectures"] = "nav.attendanceTopics";
  }
  // college/university staff: lecture-wise attendance is THE register (tester issue 15); the day register stays reachable from
  // the Attendance and topics page (a link for class teachers), it just leaves the menu
  if (["subject_teacher", "class_teacher", "principal", "office", "management"].includes(role)) {
    hide.push("/dashboard/attendance");
    rename["/dashboard/lectures"] = "nav.attendanceTopics";
  }
  if (role === "student" || role === "subject_teacher" || role === "class_teacher" || role === "principal") rename["/dashboard/homework"] = "nav.assignments";

  // a teacher who also holds a position: the position's pages under their own heading
  const duties = (role === "subject_teacher" || role === "class_teacher") && types.some((t) => t !== "faculty");
  // exam duties (invigilation, scripts, papers) sit with the other position pages, not with teaching
  return { hide, duties, dutyPages: duties ? [...EXAM_OPS, "/dashboard/accreditation"] : undefined, rename };
}
