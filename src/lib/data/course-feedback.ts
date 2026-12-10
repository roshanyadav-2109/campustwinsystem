// Course feedback (0982), server side. Every read is a database function that checks who is asking: a student sees only
// their own list; a teacher their own rows; a HoD or Dean their departments; the IQAC, office, head and governing body all.
import { untyped } from "@/lib/data/schedule";
import type { CfbKind, CfbMine, CfbQuestion, CfbReport, CfbSettings, CfbWindows } from "@/lib/course-feedback-shared";
export * from "@/lib/course-feedback-shared";

type J = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const numOrNull = (v: unknown) => (v == null ? null : Number(v));
const str = (v: unknown) => (v == null ? null : String(v));
const questions = (v: unknown): CfbQuestion[] => ((v ?? []) as J[]).map((q) => ({ k: String(q.k), prompt: String(q.prompt) }));

export async function getMyCourseFeedback(): Promise<CfbMine | { error: string }> {
  const db = await untyped();
  const { data, error } = await db.rpc("cfb_my");
  if (error) return { error: error.message };
  const d = (data ?? {}) as J;
  return {
    hallTicketRule: d.hall_ticket_rule === true,
    windows: ((d.windows ?? []) as J[]).map((w) => ({
      id: num(w.id), kind: w.kind as CfbKind, closesAt: String(w.closes_at), questions: questions(w.questions),
      items: ((w.items ?? []) as J[]).map((i) => ({ courseId: num(i.course_id), staffId: num(i.staff_id), code: String(i.code), course: String(i.course), teacher: String(i.teacher), done: i.done === true })),
    })),
  };
}

export async function getCourseFeedbackWindows(): Promise<CfbWindows | { error: string }> {
  const db = await untyped();
  const { data, error } = await db.rpc("cfb_windows");
  if (error) return { error: error.message };
  const d = (data ?? {}) as J;
  return {
    canRun: d.can_run === true, canAll: d.can_all === true, isHod: d.is_hod === true, minResponses: num(d.min_responses),
    semesters: ((d.semesters ?? []) as J[]).map((s) => ({ id: num(s.id), label: String(s.label), current: s.current === true })),
    windows: ((d.windows ?? []) as J[]).map((w) => ({
      id: num(w.id), semesterId: num(w.semester_id), kind: w.kind as CfbKind, status: w.status as "draft" | "open" | "closed", closed: w.closed === true,
      opensAt: String(w.opens_at), closesAt: String(w.closes_at), semester: String(w.semester),
      due: num(w.due), done: num(w.done), students: num(w.students), studentsDone: num(w.students_done),
    })),
  };
}

export async function getCourseFeedbackReport(windowId: number): Promise<CfbReport | null> {
  const db = await untyped();
  const { data, error } = await db.rpc("cfb_report", { p_window: windowId });
  if (error || !data) return null;
  const d = data as J;
  return {
    id: num(d.id), kind: d.kind as CfbKind, status: String(d.status), closed: d.closed === true, opensAt: String(d.opens_at), closesAt: String(d.closes_at),
    minResponses: num(d.min_responses), canAll: d.can_all === true, questions: questions(d.questions),
    rows: ((d.rows ?? []) as J[]).map((r) => ({
      courseId: num(r.course_id), staffId: num(r.staff_id), code: String(r.code), course: String(r.course), teacher: String(r.teacher), department: str(r.department),
      due: num(r.due), done: num(r.done), mine: r.mine === true, shown: r.shown === true, answers: numOrNull(r.answers), average: numOrNull(r.average),
      byQuestion: r.by_question ? Object.fromEntries(Object.entries(r.by_question as J).map(([k, v]) => [k, Number(v)])) : null, commentCount: numOrNull(r.comment_count),
    })),
    sections: ((d.sections ?? []) as J[]).map((s) => ({ section: String(s.section), students: num(s.students), finished: num(s.finished) })),
  };
}

export async function getCourseFeedbackSettings(): Promise<CfbSettings | null> {
  const db = await untyped();
  const { data, error } = await db.rpc("cfb_settings");
  if (error || !data) return null;
  const d = data as J;
  return { canEdit: d.can_edit === true, minResponses: num(d.min_responses), hallTicketRule: d.hall_ticket_rule === true, defaultQuestions: d.default_questions === true, questions: questions(d.questions) };
}
