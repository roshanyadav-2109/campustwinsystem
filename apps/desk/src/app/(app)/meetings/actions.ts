"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Meeting actions (migrations 1090, 1091) run on the signed-in person's own session; the database decides who may do what.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => (/^\d+$/.test(str(f, k)) ? Number(str(f, k)) : null);

async function call(fn: string, args: Record<string, unknown>, ok: string, go?: (data: unknown) => string): Promise<ActionResult> {
  const { db } = await getCtx();
  const { data, error } = await loose(db).rpc(fn, args);
  if (error) return { error: friendly(error.message) };
  revalidatePath("/meetings", "layout");
  revalidatePath("/tasks", "layout");
  return go ? { ok, go: go(data) } : { ok };
}

function details(f: FormData) {
  return { title: str(f, "title"), held_on: str(f, "held_on"), starts_at: str(f, "starts_at"), place: str(f, "place"), link: str(f, "link") };
}

export async function callMeeting(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { org } = await getCtx();
  const items = str(f, "items").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 60);
  return call("meeting_save", { p_org: org.id, p_meeting: null, p_in: { ...details(f), committee_id: num(f, "committee"), items } }, "Meeting called.", (id) => `/meetings/${id}`);
}
export async function saveMeeting(_: ActionResult, f: FormData) {
  const { org } = await getCtx();
  return call("meeting_save", { p_org: org.id, p_meeting: num(f, "meeting"), p_in: details(f) }, "Meeting saved.");
}
export async function cancelMeeting(_: ActionResult, f: FormData) { return call("meeting_cancel", { p_meeting: num(f, "meeting"), p_reason: str(f, "reason") }, "Meeting cancelled."); }
export async function addItem(_: ActionResult, f: FormData) { return call("meeting_item_add", { p_meeting: num(f, "meeting"), p_title: str(f, "title") }, "Agenda item added."); }
export async function moveItem(_: ActionResult, f: FormData) { return call("meeting_item_move", { p_item: num(f, "item"), p_by: str(f, "by") === "up" ? -1 : 1 }, "Order changed."); }
export async function removeItem(_: ActionResult, f: FormData) { return call("meeting_item_remove", { p_item: num(f, "item") }, "Agenda item removed."); }
export async function saveAttendance(_: ActionResult, f: FormData) {
  const present = f.getAll("present").map(String).filter((x) => /^\d+$/.test(x)).map(Number);
  return call("meeting_attendance", { p_meeting: num(f, "meeting"), p_present: present }, "Attendance saved.");
}
export async function saveMinute(_: ActionResult, f: FormData) { return call("meeting_minute", { p_item: num(f, "item"), p_minutes: str(f, "minutes"), p_decision: str(f, "decision") }, "Minutes saved."); }
export async function approveMinutes(_: ActionResult, f: FormData) { return call("meeting_approve", { p_meeting: num(f, "meeting") }, "Minutes approved."); }
export async function addCorrection(_: ActionResult, f: FormData) { return call("meeting_correct", { p_meeting: num(f, "meeting"), p_item: num(f, "item"), p_body: str(f, "body") }, "Correction recorded."); }
export async function addAction(_: ActionResult, f: FormData) {
  const user = str(f, "user");
  return call("meeting_action_add", { p_item: num(f, "item"), p_title: str(f, "title"), p_user: /^[0-9a-f-]{36}$/i.test(user) ? user : null, p_due: str(f, "due_date") || null }, "Action given.");
}
export async function removeAction(_: ActionResult, f: FormData) { return call("meeting_action_remove", { p_task: num(f, "task") }, "Action removed."); }
