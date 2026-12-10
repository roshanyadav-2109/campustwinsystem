"use server";
import { revalidatePath } from "next/cache";
import { refreshReference } from "@/lib/data/reference";
import { createClient } from "@/lib/supabase/server";

export type PromotionDecision = {
  student_id: number;
  outcome: "promoted" | "retained" | "transferred" | "graduated";
  to_section_id?: number | null;
  remark?: string;
};

// Apply a batch of promotion decisions for a class (office/admin only, enforced
// by the commit_promotion RPC). Creates next-year enrollments, marks TC/alumni,
// and records every outcome for the principal/class-teacher summary.
export async function commitPromotion(input: { fromYear: number; toYear: number; rows: PromotionDecision[] }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("commit_promotion", {
    p_from_year: input.fromYear,
    p_to_year: input.toYear,
    p_rows: input.rows,
  });
  if (error) return { ok: false as const, error: error.message };
  refreshReference(); // school years are in the shared reference copy
  revalidatePath("/dashboard/promotion");
  revalidatePath("/dashboard/students");
  return { ok: true as const, count: Number(data ?? 0) };
}

// Create a new academic session (office/admin only, enforced by RLS). Added as
// a non-current year so the office can then promote the cohort into it.
export async function createAcademicYear(input: { name: string; startDate: string; endDate: string }) {
  const supabase = await createClient();
  const name = input.name.trim();
  if (!name || !input.startDate || !input.endDate) return { ok: false as const, error: "All fields are required" };
  const { error } = await supabase.from("academic_year").insert({
    name, start_date: input.startDate, end_date: input.endDate, is_current: false,
  });
  if (error) return { ok: false as const, error: error.message };
  refreshReference();
  revalidatePath("/dashboard/promotion");
  return { ok: true as const };
}

// Schools (0252): the class teacher recommends each student's outcome for their own class.
export async function recommendPromotion(input: { fromYear: number; toYear: number; rows: { student_id: number; outcome: PromotionDecision["outcome"]; remark?: string }[] }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("recommend_promotion" as never, { p_from_year: input.fromYear, p_to_year: input.toYear, p_rows: input.rows } as never);
  if (error) return { ok: false as const, error: error.code === "P0001" ? error.message : "Could not save the recommendations. Try again." };
  revalidatePath("/dashboard/promotion");
  return { ok: true as const, count: Number(data ?? 0) };
}

// Schools (0252): the principal approves the class teacher's recommendations, or returns them with a note.
export async function decidePromotion(ids: number[], approve: boolean, note?: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("decide_promotion" as never, { p_ids: ids, p_approve: approve, p_note: note ?? null } as never);
  if (error) return { ok: false as const, error: error.code === "P0001" ? error.message : "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath("/dashboard/promotion");
  return { ok: true as const, count: Number(data ?? 0) };
}

// "Start the new year" (0802): the database checks who may, that promotion is finished, that the screen is not stale
// (from must still be the current year, to the very next one) and that warnings were accepted (force).
export async function startNewYear(input: { fromYear: number; toYear: number; force: boolean }) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("year_switch_start" as never, { p_from: input.fromYear, p_to: input.toYear, p_force: !!input.force } as never);
  if (error) return { ok: false as const, error: error.code === "P0001" ? error.message : "Could not start the new year. Try again; nothing was changed." };
  refreshReference(); // every page reads the current year from the shared reference copy
  revalidatePath("/dashboard", "layout");
  return { ok: true as const };
}

// CampusTwin Support only, the same day (0802).
export async function undoYearSwitch(input: { switchId: number; reason: string }) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("year_switch_undo" as never, { p_switch: input.switchId, p_reason: input.reason.trim().slice(0, 300) } as never);
  if (error) return { ok: false as const, error: error.code === "P0001" ? error.message : "Could not undo. Try again." };
  refreshReference();
  revalidatePath("/dashboard", "layout");
  return { ok: true as const };
}

// ---------- colleges and universities: promotion rules and runs (0941) ----------
// The database decides who may (office, head, Controller of Examinations and deputy); these pass the request on.
type Res = { ok: true; message?: string } | { ok: false; error: string };
const plainErr = (e: { message?: string; code?: string } | null, fallback: string) =>
  e?.message && e.code === "P0001" && e.message.length < 300 ? e.message : `${fallback} Try again; if it keeps failing, ask the office (see Who to contact).`;
const PROM = "/dashboard/promotion";

export type PromRule = { id: number; programme_id: number; year_no: number; min_credits: number | null; max_backlogs: number | null; must_clear_year: number | null };
export type TimeLimit = { programme_id: number; max_years: number; warn_months: number };
export type RunRow = {
  student_id: number; full_name: string; admission_no: string; section_name: string | null; credits: number; backlogs: number; pending: string[]; reasons: string[];
  proposed: Outcome; outcome: Outcome; note: string | null; deadline: string | null; time_flag: "ok" | "warn" | "over"; applied: boolean; recheck: "cleared" | "now_fails" | null; entry: string | null;
};
export type Outcome = "promote" | "atkt" | "provisional" | "year_back";

export async function savePromotionRule(input: { programmeId: number; yearNo: number; minCredits: string; maxBacklogs: string; mustClearYear: string }): Promise<Res> {
  const n = (v: string) => (v.trim() === "" ? null : Number(v));
  const min = n(input.minCredits), max = n(input.maxBacklogs), clear = n(input.mustClearYear);
  if ([min, max, clear].some((v) => v !== null && (!Number.isFinite(v) || v < 0))) return { ok: false, error: "Use numbers, or leave a box blank." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_promotion_rule" as never, { p_programme: input.programmeId, p_year_no: input.yearNo, p_min_credits: min, p_max_backlogs: max, p_must_clear_year: clear } as never);
  if (error) return { ok: false, error: plainErr(error, "Could not save the rule.") };
  revalidatePath(PROM);
  return { ok: true, message: "Rule saved." };
}
export async function removePromotionRule(id: number): Promise<Res> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_promotion_rule" as never, { p_id: id } as never);
  if (error) return { ok: false, error: plainErr(error, "Could not remove the rule.") };
  revalidatePath(PROM);
  return { ok: true };
}
export async function saveTimeLimit(programmeId: number, maxYears: string, warnMonths: string): Promise<Res> {
  const years = maxYears.trim() === "" ? null : Number(maxYears);
  const warn = warnMonths.trim() === "" ? 6 : Number(warnMonths);
  if ((years !== null && !Number.isFinite(years)) || !Number.isFinite(warn)) return { ok: false, error: "Use numbers." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_time_limit" as never, { p_programme: programmeId, p_max_years: years, p_warn_months: warn } as never);
  if (error) return { ok: false, error: plainErr(error, "Could not save the time limit.") };
  revalidatePath(PROM);
  return { ok: true, message: "Time limit saved." };
}

export async function proposePromotion(classId: number, fromYear: number, toYear: number): Promise<{ ok: true; runId: number } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("propose_promotion" as never, { p_class: classId, p_from_year: fromYear, p_to_year: toYear } as never);
  if (error) return { ok: false, error: plainErr(error, "Could not propose outcomes.") };
  revalidatePath(PROM);
  return { ok: true, runId: Number(data) };
}
export async function loadRun(runId: number): Promise<{ ok: true; rows: RunRow[] } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("promotion_run_rows" as never, { p_run: runId } as never);
  if (error) return { ok: false, error: plainErr(error, "Could not load the proposal.") };
  return { ok: true, rows: (data ?? []) as unknown as RunRow[] };
}
export async function setRunOutcome(runId: number, studentIds: number[], outcome: Outcome, note: string): Promise<Res> {
  if (!studentIds.length) return { ok: false, error: "Tick the students first." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_promotion_outcome" as never, { p_run: runId, p_students: studentIds, p_outcome: outcome, p_note: note.trim() || null } as never);
  if (error) return { ok: false, error: plainErr(error, "Could not change the outcome.") };
  return { ok: true, message: "Changed." };
}
export async function confirmRun(runId: number, studentIds?: number[]): Promise<Res> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("confirm_promotion" as never, { p_run: runId, p_students: studentIds?.length ? studentIds : null } as never);
  if (error) return { ok: false, error: plainErr(error, "Could not confirm.") };
  refreshReference();
  revalidatePath(PROM);
  revalidatePath("/dashboard/students");
  return { ok: true, message: `${Number(data ?? 0)} students moved.` };
}
export async function recheckRun(runId: number): Promise<Res> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("recheck_promotion" as never, { p_run: runId } as never);
  if (error) return { ok: false, error: plainErr(error, "Could not check again.") };
  return { ok: true, message: `${Number(data ?? 0)} provisional students checked again.` };
}
