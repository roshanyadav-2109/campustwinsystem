"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str, istInput } from "@/lib/drive";
import { audienceFrom, listOf } from "@/lib/tests";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;
const num = (f: FormData, k: string) => { const n = Number(f.get(k)); return Number.isInteger(n) && n > 0 ? n : null; };
const done = (ok: string): ActionResult => { revalidatePath("/office/training", "layout"); return { ok }; };

export async function saveTraining(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = num(f, "id");
  const p = { name: str(f, "name"), kind: str(f, "kind"), trainer: str(f, "trainer"), description: str(f, "description"), mode: str(f, "mode"),
    venue_or_link: str(f, "venue_or_link"), starts_on: str(f, "starts_on"), ends_on: str(f, "ends_on"), schedule: str(f, "schedule"), capacity: str(f, "capacity"),
    min_attendance_pct: str(f, "min_attendance_pct"), certificate: f.get("certificate") === "1", self_enrol: f.get("self_enrol") === "1",
    status: str(f, "status") || "planned", company_id: str(f, "company_id"), audience: audienceFrom(f) };
  if (!p.name) return { error: "Give the training a name." };
  const { data, error } = await loose(db).rpc("training_save", { p_org: org.id, p_id: id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/training", "layout");
  return id ? { ok: "Saved." } : { ok: "Training added.", go: `/office/training/${data}` };
}

export async function saveSession(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const s = istInput(f.get("starts")), e = istInput(f.get("ends"));
  if (!s || !e) return { error: "Choose the start and end." };
  const { error } = await loose(db).rpc("training_session_save", { p_org: org.id, p_training: num(f, "training"), p_id: num(f, "id"), p_starts: s, p_ends: e, p_topic: str(f, "topic") });
  return error ? { error: friendly(error.message) } : done("Session saved.");
}

export async function removeSession(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("training_session_remove", { p_org: org.id, p_id: num(f, "id") });
  return error ? { error: friendly(error.message) } : done("Session removed.");
}

export async function openQr(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("training_session_qr", { p_org: org.id, p_id: num(f, "id"), p_minutes: num(f, "minutes") ?? 15 });
  return error ? { error: friendly(error.message) } : done("Check-in code made. Show it to the students.");
}

// Roll numbers (one per line or comma separated) -> students the person can see -> enrol.
export async function enrolRolls(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const rolls = listOf(f.get("rolls")).slice(0, 500);
  if (!rolls.length) return { error: "Enter at least one roll number." };
  const { data: found } = await loose(db).from("student").select("id, roll_number").eq("org_id", org.id).in("roll_number", rolls);
  const ids = ((found ?? []) as { id: number }[]).map((x) => x.id);
  if (!ids.length) return { error: "None of these roll numbers was found." };
  const { data, error } = await loose(db).rpc("training_enrol", { p_org: org.id, p_training: num(f, "training"), p_students: ids });
  if (error) return { error: friendly(error.message) };
  const r = data as { enrolled: number; waitlisted: number };
  return done(`${r.enrolled} enrolled, ${r.waitlisted} on the waiting list${rolls.length > ids.length ? `, ${rolls.length - ids.length} not found` : ""}.`);
}

export async function markAttendance(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const present = f.getAll("present").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const { error } = await loose(db).rpc("training_attendance_mark", { p_org: org.id, p_session: num(f, "session"), p_present: present });
  return error ? { error: friendly(error.message) } : done("Attendance saved.");
}

export async function completeTraining(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { data, error } = await loose(db).rpc("training_complete", { p_org: org.id, p_training: num(f, "training") });
  if (error) return { error: friendly(error.message) };
  const r = data as { completed: number; certificates: number };
  return done(`Training closed: ${r.completed} completed, ${r.certificates} certificates issued.`);
}

export async function revokeCertificate(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("training_certificate_revoke", { p_org: org.id, p_id: num(f, "id"), p_reason: str(f, "reason") });
  return error ? { error: friendly(error.message) } : done("Certificate revoked.");
}
