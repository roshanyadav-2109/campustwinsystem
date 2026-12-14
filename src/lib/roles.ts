// Access from positions (colleges and universities). The database applies the
// same rules (app.is_exams, app.can_publish_results); these only shape the screens.
import type { Session } from "@/lib/session";

export const EXAM_TYPES = ["exams_head", "exams_deputy", "exams_staff"];

/** The exam cell: exam timetable, hall tickets, results preview. Schools: the office and the head count too. Colleges and
 *  universities (owner, 13 Dec 2026): the exam cell is its own office, so only exam positions and the exam-cell account
 *  (app.is_exams, 1004); the head, the office, Deans and HoDs only see published results. */
export function isExams(s: Session | null | undefined): boolean {
  if (!s) return false;
  if (s.school.higherEd) return s.accessTypes.some((t) => EXAM_TYPES.includes(t));
  return isOffice(s) || s.isHead || s.accessTypes.some((t) => EXAM_TYPES.includes(t));
}

/** Higher education only: someone who leads or runs the institution (head, office, management, Dean, HoD) but holds no exam
 *  position: they see published results and summaries, never exam-cell work, unpublished marks or decoding. */
export function examOutsider(s: Session | null | undefined): boolean {
  return !!s && s.school.higherEd && !isExams(s)
    && (s.isAdminScope || s.staffRole === "management" || s.accessTypes.some((t) => ["dean", "dept_head", "programme_coord"].includes(t)));
}

/** The institution's set-up (details, programmes, classes, staff, students, fees, timetable, sign-in): the office, the
 *  account's main admin or the IT coordinator (owner, 13 Dec 2026). The database applies app.can_set_up (1005). */
export function canSetUp(s: Session | null | undefined): boolean {
  return !!s && (s.canSetUp === true || s.staffRole === "office" || s.erpCoordinator) && s.staffRole !== "management";
}

/** Office work: the office record or a registrar position (kept when a head position also applies). */
export function isOffice(s: Session | null | undefined): boolean {
  return !!s && (s.staffRole === "office" || s.baseStaffRole === "office" || s.accessTypes.includes("registrar"));
}

/** Fees and payments: the office, or a finance head (who has no other office powers). */
export function isFinance(s: Session | null | undefined): boolean {
  return isOffice(s) || (!!s && s.accessTypes.includes("finance_head"));
}

/** Roles and positions, logins and access: the office or the head, not a deputy head. */
export function managesPeople(s: Session | null | undefined): boolean {
  return !!s && (s.staffRole === "office" || s.staffRole === "principal") && !s.deputyOnly;
}

/** Exam cell leads: evaluation schemes and exam rules. */
export function isExamsLead(s: Session | null | undefined): boolean {
  if (!s) return false;
  const lead = s.accessTypes.includes("exams_head") || s.accessTypes.includes("exams_deputy");
  return s.school.higherEd ? lead : isOffice(s) || s.isHead || lead;
}

/** Who sets the attendance lock and holds: administration or the examinations head. */
export function setsAttendanceRules(s: Session | null | undefined): boolean {
  return !!s && (s.staffRole === "office" || s.staffRole === "principal" || s.accessTypes.includes("exams_head"));
}

/** The examinations department (or the office/principal): sets each subject's attendance rule over the teacher's. */
export function isExamsDept(s: Session | null | undefined): boolean {
  return !!s && (s.isAdminScope || s.staffRole === "office" || s.accessTypes.some((t) => t === "exams_head" || t === "exams_deputy" || t === "exams_staff"));
}

export const SCOPED_TYPES = ["dean", "dept_head", "programme_coord"];

/** Head of Department, Dean or Programme Coordinator: their own department, faculty or programme. */
export function isScopedLead(s: Session | null | undefined): boolean {
  return !!s && s.accessTypes.some((t) => SCOPED_TYPES.includes(t));
}
