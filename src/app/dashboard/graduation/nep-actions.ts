"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSession } from "@/lib/session";

// NEP tracks (0956), optional per programme: minor, honours, honours with research, exits with an award and re-entry.
// The database decides who may do what (graduation admins set rules and decide exits; the HoD or the office decides
// minors and honours; the student applies); these pass the request on and turn refusals into plain sentences.
type Err = { ok: false; error: string };
type Done = { ok: true; message?: string } | Err;
const clean = (e: { message?: string; code?: string } | null, fallback: string) =>
  e?.message && e.code === "P0001" && e.message.length < 400 ? e.message
    : e?.code === "42501" || /row-level security/.test(e?.message ?? "") ? "Only the Registrar, the Controller of Examinations or the head can change this."
    : `${fallback} Try again; if it keeps failing, ask the Registrar (see Who to contact).`;
async function heSession() {
  const s = await getSession();
  return s && s.school.higherEd ? s : null;
}
const done = (msg?: string): Done => { revalidatePath("/dashboard/graduation"); return { ok: true, message: msg }; };
const NOT_HE: Err = { ok: false, error: "NEP tracks are for colleges and universities." };

export type NepSetting = {
  minor_on: boolean; minor_credits: number; minor_from_semester: number;
  honours_on: boolean; honours_min_cgpa: number | null; research_on: boolean; research_title: string | null; research_min_cgpa: number; research_credits: number; gate_semester: number;
  exits_on: boolean; reentry_years: number;
};
const NEP_DEFAULT: NepSetting = { minor_on: false, minor_credits: 18, minor_from_semester: 3, honours_on: false, honours_min_cgpa: null, research_on: false,
  research_title: null, research_min_cgpa: 7.5, research_credits: 12, gate_semester: 6, exits_on: false, reentry_years: 3 };
export type ExitLevel = { id: number; year_no: number; title: string; min_credits: number; exit_course_id: number | null };
export type Minor = { id: number; name: string; department_id: number | null; active: boolean; courses: { course_id: number; code: string; name: string }[] };
export type NepRules = { setting: NepSetting; levels: ExitLevel[]; minors: Minor[]; departments: { id: number; name: string }[];
  sections: { id: number; label: string; year_no: number }[] };
export type NepRequest = { id: number; student_id: number; full_name: string; admission_no: string; programme_code: string | null; year_no: number | null; kind: "minor" | "honours" | "research" | "exit" | "reentry";
  minor: string | null; exit_year: number | null; exit_title: string | null; note: string | null; status: string; decision_note: string | null; created_at: string; decided_at: string | null;
  gate_cgpa: number | null; can_decide: boolean };
export type NepAward = { id: number; student_id: number; full_name: string; admission_no: string; programme_id: number; programme_code: string; year_no: number; title: string;
  credits: number; cgpa: number | null; awarded_on: string; reentered_at: string | null; reentry_until: string | null };
/** A student's NEP picture (student_nep_status). */
export type NepStatus = {
  on: boolean; programme_id?: number; year_no?: number | null; years?: number | null; setting?: NepSetting | null;
  minor?: { id: number; name: string; earned: number; required: number } | null; minors?: { id: number; name: string; courses: string[] | null }[];
  track?: "honours" | "research" | null; gate_cgpa?: number | null;
  requests?: { id: number; kind: NepRequest["kind"]; minor: string | null; exit_year: number | null; note: string | null; status: string; decision_note: string | null; created_at: string; decided_at: string | null }[];
  awards?: { id: number; year_no: number; title: string; credits: number; cgpa: number | null; awarded_on: string; reentered_at: string | null; reentry_until: string | null }[];
  exits?: { year_no: number; title: string; min_credits: number; exit_course: string | null; reasons: string[] }[];
  credits?: number; cgpa?: number | null; full?: { title: string | null; eligible: boolean; reasons: string[] }; qualifies?: string | null;
};

// ---------- programme rules (graduation admins) ----------
export async function loadNepRules(programmeId: number): Promise<({ ok: true } & NepRules) | Err> {
  if (!(await heSession())) return NOT_HE;
  const supabase = await createClient();
  const acadDb = supabase.schema("acad" as never);
  const [s, l, m, mc, d, cl] = await Promise.all([
    acadDb.from("nep_setting" as never).select("minor_on, minor_credits, minor_from_semester, honours_on, honours_min_cgpa, research_on, research_title, research_min_cgpa, research_credits, gate_semester, exits_on, reentry_years").eq("programme_id", programmeId).maybeSingle(),
    acadDb.from("nep_exit_level" as never).select("id, year_no, title, min_credits, exit_course_id").eq("programme_id", programmeId).order("year_no"),
    acadDb.from("nep_minor" as never).select("id, name, department_id, active").order("name"),
    acadDb.from("nep_minor_course" as never).select("minor_id, course_id, course:course_id(code, name)").limit(5000),
    supabase.from("department" as never).select("id, name").order("name"),
    supabase.from("class").select("id, name, year_no" as "id").eq("programme_id" as never, programmeId as never).order("name"),
  ]);
  const err = s.error ?? l.error ?? m.error ?? mc.error ?? d.error ?? cl.error;
  if (err) return { ok: false, error: clean(err, "Could not load the NEP options.") };
  const classes = (cl.data ?? []) as unknown as { id: number; name: string; year_no: number | null }[];
  const { data: secs } = classes.length ? await supabase.from("section").select("id, name, class_id").in("class_id", classes.map((c) => c.id)) : { data: [] };
  const byClass = new Map(classes.map((c) => [c.id, c]));
  const courses = (mc.data ?? []) as unknown as { minor_id: number; course_id: number; course: { code: string; name: string } | null }[];
  return {
    ok: true,
    setting: (s.data as unknown as NepSetting | null) ?? NEP_DEFAULT,
    levels: (l.data ?? []) as unknown as ExitLevel[],
    minors: ((m.data ?? []) as unknown as Omit<Minor, "courses">[]).map((x) => ({ ...x, courses: courses.filter((c) => c.minor_id === x.id).map((c) => ({ course_id: c.course_id, code: c.course?.code ?? "", name: c.course?.name ?? "" })) })),
    departments: (d.data ?? []) as unknown as { id: number; name: string }[],
    sections: ((secs ?? []) as { id: number; name: string; class_id: number }[]).map((x) => ({ id: x.id, label: `${byClass.get(x.class_id)?.name ?? ""} ${x.name}`.trim(), year_no: byClass.get(x.class_id)?.year_no ?? 0 }))
      .sort((a, b) => a.year_no - b.year_no || a.label.localeCompare(b.label)),
  };
}

export async function saveNepSetting(programmeId: number, patch: Partial<NepSetting>): Promise<Done> {
  if (!(await heSession())) return NOT_HE;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_nep_setting" as never, { p_programme: programmeId, p: patch } as never);
  if (error) return { ok: false, error: clean(error, "Could not save.") };
  return done("Saved.");
}
export async function saveExitLevel(programmeId: number, input: { year: number; title: string; minCredits: string; courseId: number | null }): Promise<Done> {
  const credits = Number(input.minCredits);
  if (!input.title.trim()) return { ok: false, error: "Name the award, for example UG Certificate in Physics." };
  if (!input.minCredits.trim() || !Number.isFinite(credits) || credits < 0) return { ok: false, error: "Give the credits needed as a number." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_nep_exit_level" as never, { p_programme: programmeId, p_year: input.year, p_title: input.title.trim(), p_min_credits: credits, p_exit_course: input.courseId } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the exit.") };
  return done("Saved.");
}
export async function removeExitLevel(id: number): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_nep_exit_level" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not remove it.") };
  return done();
}
export async function saveMinor(input: { id: number | null; name: string; departmentId: number | null; active: boolean }): Promise<Done> {
  if (!input.name.trim()) return { ok: false, error: "Name the minor, for example Economics." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_nep_minor" as never, { p_id: input.id, p_name: input.name.trim(), p_department: input.departmentId, p_active: input.active } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the minor.") };
  return done("Saved.");
}
export async function setMinorCourse(minorId: number, courseId: number, on: boolean): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_nep_minor_course" as never, { p_minor: minorId, p_course: courseId, p_on: on } as never);
  if (error) return { ok: false, error: clean(error, "Could not change the minor.") };
  return done();
}

// ---------- requests and awards (office, HoD) ----------
export async function loadNepDesk(status: "pending" | "all"): Promise<{ ok: true; requests: NepRequest[]; awards: NepAward[] } | Err> {
  if (!(await heSession())) return NOT_HE;
  const supabase = await createClient();
  const [r, a] = await Promise.all([
    supabase.rpc("nep_requests" as never, { p_status: status === "all" ? null : "pending" } as never),
    supabase.rpc("nep_awards" as never),
  ]);
  if (r.error) return { ok: false, error: clean(r.error, "Could not load the requests.") };
  return { ok: true, requests: (r.data ?? []) as unknown as NepRequest[], awards: (a.data ?? []) as unknown as NepAward[] };
}
export async function decideNep(id: number, approve: boolean, note: string, confirmDues = false): Promise<Done> {
  if (!approve && !note.trim()) return { ok: false, error: "Give the student a reason." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_nep_request" as never, { p_id: id, p_approve: approve, p_note: note.trim() || null, p_confirm_dues: confirmDues } as never);
  if (error) return { ok: false, error: clean(error, "Could not save the decision.") };
  return done(approve ? "Approved." : "Rejected.");
}
export async function recordExit(input: { admissionNo: string; year: number; note: string; confirmDues: boolean }): Promise<Done> {
  if (!input.admissionNo.trim()) return { ok: false, error: "Give the admission no." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("nep_record_exit" as never, { p_admission_no: input.admissionNo.trim(), p_year: input.year, p_note: input.note.trim() || null, p_confirm_dues: input.confirmDues } as never);
  if (error) return { ok: false, error: clean(error, "Could not record the exit.") };
  return done("Exit recorded and the award written.");
}
export async function reenter(awardId: number, sectionId: number, yearId: number, note: string): Promise<Done> {
  if (!sectionId || !yearId) return { ok: false, error: "Choose the section and the year." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("nep_reenter" as never, { p_award: awardId, p_section: sectionId, p_year: yearId, p_note: note.trim() || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not re-admit the student.") };
  return done("Re-admitted. Their earlier results still count.");
}

// ---------- the student ----------
export async function nepApply(kind: NepRequest["kind"], input: { minorId?: number | null; exitYear?: number | null; note?: string }): Promise<Done> {
  const s = await heSession();
  if (!s || s.role !== "student") return { ok: false, error: "Only the student applies, from their own login." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("nep_apply" as never, { p_kind: kind, p_minor: input.minorId ?? null, p_exit_year: input.exitYear ?? null, p_note: input.note?.trim() || null } as never);
  if (error) return { ok: false, error: clean(error, "Could not send the request.") };
  return done("Sent. You will see the decision here.");
}
export async function nepWithdraw(id: number): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("nep_withdraw" as never, { p_id: id } as never);
  if (error) return { ok: false, error: clean(error, "Could not withdraw it.") };
  return done("Withdrawn.");
}
