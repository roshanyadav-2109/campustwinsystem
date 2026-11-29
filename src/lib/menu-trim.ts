import "server-only";
import type { Session } from "@/lib/session";
import type { MenuTrim } from "@/lib/nav";

// What a college or university person's side menu leaves out because it doesn't apply to them right now.
// The pages stay openable (links from dashboards keep working); only the menu gets shorter.
// Schools are unchanged.

type Facts = { exam_cell: boolean; setter: boolean; duty: boolean; scripts: boolean; rider: boolean };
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

export async function menuTrim(session: Session, supabase: Rpc): Promise<MenuTrim> {
  if (!session.school.higherEd) return {};
  const role = session.navRole;
  const types = session.accessTypes;
  const has = (...t: string[]) => t.some((x) => types.includes(x));
  const needsFacts = ["principal", "office", "management", "subject_teacher", "class_teacher", "student", "guardian"].includes(role);
  const f: Facts = (needsFacts ? await factsFor(`${session.userId}:${session.schoolId}`, supabase) : null)
    ?? { exam_cell: false, setter: false, duty: false, scripts: false, rider: true };
  const hide: string[] = [];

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

  // a teacher who also holds a position: the position's pages under their own heading
  const duties = (role === "subject_teacher" || role === "class_teacher") && types.some((t) => t !== "faculty");
  // exam duties (invigilation, scripts, papers) sit with the other position pages, not with teaching
  return { hide, duties, dutyPages: duties ? EXAM_OPS : undefined };
}
