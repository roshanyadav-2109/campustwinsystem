"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { dbError, intOrNull, str } from "@/lib/act";
import type { ActionResult } from "@/components/action-form";
import { decodeJpeg, dropPhoto, photoKey, putPhoto } from "@/lib/frontdesk/photo";

// Front desk actions (package D). Rows are written in the person's own session; 0319's row security allows only the
// staff of the gate or desk named on the row (heads: every one), and the gate pass rules decide each step.
const t = (f: FormData, k: string, n: number) => str(f, k).slice(0, n);
const id = (f: FormData, k: string) => intOrNull(str(f, k));
async function writer() {
  const ctx = await getOpsCtx();
  return { ctx, ldb: loose(ctx.db), ro: ctx.readOnly };
}
const refresh = () => revalidatePath("/front-desk", "layout");
const RO = { error: "You can look here, but not change anything." };

export async function visitorIn(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, ro, ctx } = await writer();
  if (ro) return RO;
  if (!str(f, "name")) return { error: "Write the visitor's name." };
  const phone = t(f, "phone", 16);
  if (phone && !/^[0-9+ -]{6,16}$/.test(phone)) return { error: "The phone number looks wrong." };
  const unit = id(f, "unit");
  // the guard's photo (0868): stored first, then the visit row points at it; removed again if the row is refused
  const shot = str(f, "photo");
  let key: string | null = null;
  if (shot) {
    const bytes = decodeJpeg(shot);
    if (!bytes || !unit) return { error: "The photo could not be read. Take it again." };
    key = photoKey(ctx.school.id, unit);
    if (!(await putPhoto(key, bytes))) return { error: "The photo could not be saved. Try again, or remove the photo and sign the visitor in." };
  }
  const { error } = await ldb.schema("ops").from("visitor").insert({
    ops_unit_id: unit, name: t(f, "name", 80), phone: phone || null, purpose: t(f, "purpose", 120) || null, meeting: t(f, "meeting", 80) || null,
    id_proof: t(f, "id_proof", 60) || null, vehicle: t(f, "vehicle", 20).toUpperCase() || null, badge_no: t(f, "badge", 20) || null, created_by: ctx.staff.id,
    ...(key ? { photo_key: key } : {}),
  });
  if (error) {
    if (key) await dropPhoto(key);
    return { error: dbError(error, "Could not sign the visitor in.") };
  }
  refresh();
  return { ok: key ? "Signed in with photo." : "Signed in." };
}

export async function visitorOut(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, ro } = await writer();
  if (ro) return RO;
  const { data, error } = await ldb.schema("ops").from("visitor").update({ out_at: new Date().toISOString() }).eq("id", id(f, "id")).is("out_at", null).select("id");
  if (error || !data?.length) return { error: dbError(error, "Already signed out, or not at your desk.") };
  refresh();
  return { ok: "Signed out." };
}

// Sign out by the badge handed back (scan or type it): the latest visitor at this desk still inside with that badge.
export async function visitorOutByBadge(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, ro } = await writer();
  if (ro) return RO;
  const badge = t(f, "badge", 20).trim();
  if (!badge) return { error: "Scan or type the badge number." };
  const { data: found } = await ldb.schema("ops").from("visitor").select("id, name").eq("ops_unit_id", id(f, "unit")).eq("badge_no", badge).is("out_at", null)
    .order("in_at", { ascending: false }).limit(1);
  const v = (found ?? [])[0] as { id: number; name: string } | undefined;
  if (!v) return { error: `Nobody inside has badge ${badge}.` };
  const { data, error } = await ldb.schema("ops").from("visitor").update({ out_at: new Date().toISOString() }).eq("id", v.id).is("out_at", null).select("id");
  if (error || !data?.length) return { error: dbError(error, "Already signed out, or not at your desk.") };
  refresh();
  return { ok: `${v.name} signed out.` };
}

export async function findStudents(q: string): Promise<{ id: number; name: string; detail: string }[]> {
  const { ldb } = await writer();
  const { data } = await ldb.rpc("ops_find_member", { p_q: String(q ?? "").slice(0, 60), p_students: true, p_staff: false });
  return ((data ?? []) as any[]).map((r) => ({ id: Number(r.id), name: r.name, detail: r.detail ?? "" }));
}

export async function passRaise(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, ro } = await writer();
  if (ro) return RO;
  const leave = str(f, "leave_at");
  if (!id(f, "student")) return { error: "Choose the student." };
  if (!str(f, "reason") || !str(f, "pickup")) return { error: "Give the reason and who picks the child up." };
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(leave)) return { error: "Choose the date and time." };
  const { error } = await ldb.schema("ops").from("gate_pass").insert({
    ops_unit_id: id(f, "unit"), student_id: id(f, "student"), reason: t(f, "reason", 200), pickup_name: t(f, "pickup", 80),
    pickup_relation: t(f, "relation", 40) || null, pickup_phone: t(f, "phone", 16) || null, leave_at: `${leave}:00+05:30`,
  });
  if (error) return { error: dbError(error, "Could not raise the pass.") };
  refresh();
  return { ok: "Pass raised. Approve it when the parent has confirmed." };
}

export async function passDecide(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, ro, ctx } = await writer();
  if (ro) return RO;
  const status = str(f, "status");
  const from: Record<string, string> = { approved: "requested", rejected: "requested", left: "approved", cancelled: "" };
  if (!(status in from)) return { error: "Unknown step." };
  const patch: Record<string, unknown> = { status };
  if (status === "approved" || status === "rejected") { patch.decided_by = ctx.staff.id; patch.decision_note = t(f, "note", 200) || null; }
  if (status === "left") patch.left_at = new Date().toISOString();
  let q = ldb.schema("ops").from("gate_pass").update(patch).eq("id", id(f, "id"));
  q = from[status] ? q.eq("status", from[status]) : q.in("status", ["requested", "approved"]);
  const { data, error } = await q.select("id");
  if (error || !data?.length) return { error: dbError(error, "This pass has already moved on, or is not at your desk.") };
  refresh();
  return { ok: { approved: "Approved. The parents are told.", rejected: "Not approved. The parents are told.", left: "Recorded as left. The parents are told.", cancelled: "Cancelled." }[status] };
}

export async function logAdd(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, ro } = await writer();
  if (ro) return RO;
  const kind = str(f, "kind");
  if (!["enquiry", "call", "courier_in", "courier_out", "key"].includes(kind)) return { error: "Choose what this is." };
  if (!str(f, "name")) return { error: kind === "key" ? "Write who took the key." : "Write the name." };
  const phone = t(f, "phone", 16);
  if (phone && !/^[0-9+ -]{6,16}$/.test(phone)) return { error: "The phone number looks wrong." };
  const { error } = await ldb.schema("ops").from("front_desk_log").insert({
    ops_unit_id: id(f, "unit"), kind, name: t(f, "name", 80), phone: phone || null, subject: t(f, "subject", 160) || null,
    for_person: t(f, "for_person", 80) || null, ref_no: t(f, "ref_no", 40) || null, detail: t(f, "detail", 500) || null,
  });
  if (error) return { error: dbError(error, "Could not save.") };
  refresh();
  return { ok: "Saved." };
}

export async function logClose(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { ldb, ro, ctx } = await writer();
  if (ro) return RO;
  const { data, error } = await ldb.schema("ops").from("front_desk_log").update({ status: "closed", closed_at: new Date().toISOString(), closed_by: ctx.staff.id, close_note: t(f, "note", 200) || null })
    .eq("id", id(f, "id")).eq("status", "open").select("id");
  if (error || !data?.length) return { error: dbError(error, "Already closed, or not at your desk.") };
  refresh();
  return { ok: "Closed." };
}
