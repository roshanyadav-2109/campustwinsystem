"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { fromLocalInput } from "@/lib/events";
import { parseTopics } from "@/lib/mentor-match";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => { const s = str(f, k); return /^\d+$/.test(s) ? Number(s) : null; };
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
const run = async (fn: string, args: Record<string, unknown>, ok: string, go?: string): Promise<ActionResult> => {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc(fn, args);
  return error ? { error: friendly(error.message) } : done(ok, go);
};

export async function saveMentorProfile(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return run("mentor_profile_save", { p_org: org.id, p_topics: parseTopics(str(f, "topics")), p_about: str(f, "about") || null, p_availability: str(f, "availability") || null, p_capacity: num(f, "capacity") ?? 2, p_active: f.get("active") === "on" }, "Mentor profile saved.");
}
export async function askForMentor(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  return run("mentee_request_create", { p_org: org.id, p_topic: str(f, "topic"), p_message: str(f, "message") || null }, "Request saved. Pick a mentor from the suggestions.");
}
export async function closeRequest(_: ActionResult, f: FormData): Promise<ActionResult> { return run("mentee_request_close", { p_id: num(f, "id") }, "Request closed."); }
export async function pickMentor(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run("mentor_pair_request", { p_request: num(f, "request_id"), p_mentor: num(f, "mentor_id"), p_goals: str(f, "goals") || null }, "Your request was sent to the mentor.");
}
export async function respondPair(_: ActionResult, f: FormData): Promise<ActionResult> {
  return run("mentor_pair_respond", { p_pair: num(f, "id"), p_accept: f.get("accept") === "1" }, "Answer sent.");
}
export async function endPair(_: ActionResult, f: FormData): Promise<ActionResult> {
  const rating = num(f, "rating");
  return run("mentor_pair_end", { p_pair: num(f, "id"), p_completed: f.get("completed") === "1", p_rating: rating && rating >= 1 && rating <= 5 ? rating : null, p_feedback: str(f, "feedback") || null }, "The pairing has ended.", "/mentoring");
}
export async function addSession(_: ActionResult, f: FormData): Promise<ActionResult> {
  const when = fromLocalInput(str(f, "when"));
  if (!when) return { error: "Choose the date and time." };
  return run("mentor_session_add", { p_pair: num(f, "pair_id"), p_when: when, p_mode: str(f, "mode") || "online", p_minutes: num(f, "minutes") ?? 30 }, "Session added.");
}
export async function setSession(_: ActionResult, f: FormData): Promise<ActionResult> { return run("mentor_session_set", { p_session: num(f, "id"), p_status: str(f, "status") }, "Saved."); }
export async function saveNote(_: ActionResult, f: FormData): Promise<ActionResult> { return run("mentor_note_save", { p_session: num(f, "id"), p_body: str(f, "body") }, "Your private note is saved."); }

// office
export async function createPair(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  if (!num(f, "mentor_id") || !num(f, "mentee_id")) return { error: "Type a name and pick both people from the list." };
  return run("mentor_pair_create", { p_org: org.id, p_mentor: num(f, "mentor_id"), p_mentee: num(f, "mentee_id"), p_goals: str(f, "goals") || null }, "The two are paired.");
}
export async function saveProgram(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  if (!str(f, "name") || !str(f, "starts_on") || !str(f, "ends_on")) return { error: "Give the name and the dates." };
  const { error } = await loose(db).from("mentor_program").insert({ org_id: org.id, name: str(f, "name"), starts_on: str(f, "starts_on"), ends_on: str(f, "ends_on") });
  return error ? { error: /check/i.test(error.message) ? "The end date must not be before the start." : friendly(error.message) } : done("Programme created.");
}
export async function closeProgram(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).from("mentor_program").update({ status: "closed" }).eq("org_id", org.id).eq("id", num(f, "id") ?? -1);
  return error ? { error: friendly(error.message) } : done("Programme closed.");
}
