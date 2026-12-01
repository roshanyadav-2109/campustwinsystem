"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str, istInput } from "@/lib/drive";
import type { ActionResult } from "@/components/action-form";

// Recruiter portal actions. Every call goes to a plc.r_* function, which checks the recruiter, the drive being opened by the
// institution and each student's consent; nothing here decides who may see what.
type Prev = ActionResult;
const num = (f: FormData, k: string) => { const n = Number(f.get(k)); return Number.isFinite(n) && n > 0 ? n : null; };
const ids = (f: FormData, k: string) => f.getAll(k).map(Number).filter((n) => Number.isInteger(n) && n > 0);

export async function shortlist(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const apps = ids(f, "app");
  if (!apps.length) return { error: "Tick at least one applicant." };
  const status = str(f, "status") === "rejected" ? "rejected" : "shortlisted";
  const { data, error } = await loose(db).rpc("r_shortlist", { p_org: org.id, p_apps: apps, p_status: status, p_reason: str(f, "reason") || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/r", "layout");
  return { ok: `${data} ${status === "rejected" ? "not taken forward" : "shortlisted"}.` };
}

export async function proposeSlot(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const start = istInput(f.get("start"));
  if (!start) return { error: "Choose the date and time." };
  const { error } = await loose(db).rpc("r_propose_slot", { p_org: org.id, p_round: num(f, "round"), p_app: num(f, "app"), p_start: start,
    p_minutes: num(f, "minutes") ?? 30, p_url: str(f, "url") || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/r", "layout");
  return { ok: "Time proposed. The placement office confirms it." };
}

// results: one select per applicant named res_<application id>, optional score_<id>
export async function postResults(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const rows: { application_id: number; result: string; score: string | null }[] = [];
  for (const [k, v] of f.entries()) {
    const m = /^res_(\d+)$/.exec(k);
    if (m && typeof v === "string" && v) rows.push({ application_id: Number(m[1]), result: v, score: str(f, `score_${m[1]}`) || null });
  }
  if (!rows.length) return { error: "Choose at least one result." };
  const { data, error } = await loose(db).rpc("r_results", { p_org: org.id, p_round: num(f, "round"), p_rows: rows });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/r", "layout");
  const d = data as { saved: number; advanced: number; problems: unknown[] };
  return { ok: `${d.saved} results saved${d.problems.length ? `, ${d.problems.length} skipped` : ""}.` };
}

export async function postJob(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const p = { title: str(f, "title"), kind: str(f, "kind") || "job", location: str(f, "location"), work_mode: str(f, "work_mode") || "onsite",
    ctc_min: str(f, "ctc_min"), ctc_max: str(f, "ctc_max"), stipend: str(f, "stipend"), bond_months: str(f, "bond_months"),
    joining_date: str(f, "joining_date"), openings: str(f, "openings"), description: str(f, "description") };
  if (!p.title) return { error: "Give the job a title." };
  const { error } = await loose(db).rpc("r_post_job", { p_org: org.id, p_drive: num(f, "drive"), p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/r/jobs");
  return { ok: "Job sent to the placement office for approval." };
}

export async function deactivateColleague(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("recruiter_set_active", { p_org: org.id, p_id: num(f, "id"), p_active: false, p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/r/team");
  return { ok: "Access removed." };
}

// Offers are package D's (plc.record_offer checks the recruiter); shown only when the institution lets recruiters record offers.
export async function recordOffer(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("record_offer", {
    p_org: org.id, p_application: num(f, "app"), p_student: null, p_company: null, p_kind: str(f, "kind") || "offer", p_title: str(f, "title"),
    p_ctc: Number(str(f, "ctc")) || null, p_location: str(f, "location") || null, p_joining: str(f, "joining") || null, p_accept_by: str(f, "accept_by") || null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/r", "layout");
  return { ok: "Offer recorded. The student answers it in the app." };
}

export async function internFeedback(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const feedback: Record<string, unknown> = { strengths: str(f, "strengths"), improve: str(f, "improve"), would_hire: f.get("would_hire") === "1" };
  for (const k of ["technical", "communication", "teamwork", "punctuality", "overall"]) { const n = Number(str(f, k)); if (n >= 1 && n <= 5) feedback[k] = n; }
  const { error } = await loose(db).rpc("internship_feedback", { p_internship: num(f, "id"), p_feedback: feedback });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/r/offers");
  return { ok: "Feedback saved." };
}

// A PPO from the company's own intern (package D's plc.convert_ppo; 0414 gates recruiter offers on the institution's switch).
export async function convertPpo(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("convert_ppo", { p_internship: num(f, "id"), p_title: str(f, "title"), p_ctc: Number(str(f, "ctc")) || null,
    p_location: str(f, "location") || null, p_joining: str(f, "joining") || null, p_accept_by: str(f, "accept_by") || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/r/offers");
  return { ok: "Pre-placement offer recorded. The student answers it in the app." };
}
