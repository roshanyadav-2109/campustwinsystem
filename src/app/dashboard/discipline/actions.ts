"use server";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { untyped } from "@/lib/data/schedule";

export type Result = { ok: true } | { ok: false; error: string };
const CATEGORIES = new Set(["conduct", "attendance", "bullying", "property", "safety", "academic", "other"]);
const PATH = "/dashboard/discipline";

// The principal or the student's class teacher records an incident (0249 row rules decide).
export async function recordIncident(input: { studentId: number; date: string; category: string; description: string; action: string }): Promise<Result> {
  const s = await getSession();
  if (!s?.staffId) return { ok: false, error: "Only staff can record incidents." };
  if (!Number.isInteger(input.studentId) || input.studentId <= 0) return { ok: false, error: "Choose a student." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { ok: false, error: "Choose the date." };
  if (!CATEGORIES.has(input.category)) return { ok: false, error: "Choose a category." };
  const description = input.description.trim();
  if (description.length < 3 || description.length > 2000) return { ok: false, error: "Describe what happened (up to 2000 characters)." };
  const action = input.action.trim().slice(0, 1000) || null;
  const db = await untyped();
  const { error } = await db.from("discipline_incident").insert({ student_id: input.studentId, occurred_on: input.date, category: input.category,
    description, action_taken: action, recorded_by: s.staffId });
  if (error) return { ok: false, error: error.code === "42501" ? "You can record incidents only for students of your own class." : "Could not save. Try again; if it keeps failing, ask your office (see Who to contact)." };
  revalidatePath(PATH);
  return { ok: true };
}

export async function updateIncident(id: number, input: { action: string; status: "open" | "closed" }): Promise<Result> {
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Unknown incident." };
  if (input.status !== "open" && input.status !== "closed") return { ok: false, error: "Choose open or closed." };
  const db = await untyped();
  const { data, error } = await db.from("discipline_incident").update({ action_taken: input.action.trim().slice(0, 1000) || null, status: input.status })
    .eq("id", id).select("id");
  if (error || !data?.length) return { ok: false, error: "You cannot change this incident." };
  revalidatePath(PATH);
  return { ok: true };
}
