"use server";
import { actor, done, dbError, str, isDay, intOrNull, numOrNull } from "@/lib/act";
import { CATEGORIES, PRIORITIES, istIso, isHm } from "@/lib/facilities/labels";
import { discardIssued, headObject, issuedTo, keyBelongs, opsKey, presignPut, sealKey, storageReady } from "@/lib/r2";
import { deleteOrQueue, noteUpload } from "@/lib/r2-queue";
import type { ActionResult } from "@/components/action-form";

// Maintenance requests, work orders, parts, preventive schedules and time-to-fix rules (0320). The database functions
// check every step (zone staff assign and triage; the technician on a work order updates it and draws parts).

const cat = (s: string) => CATEGORIES.some(([k]) => k === s);
const prio = (s: string) => PRIORITIES.some(([k]) => k === s);
const dueFrom = (f: FormData) => {
  const d = str(f, "due_day"), t = str(f, "due_time") || "18:00";
  return isDay(d) && isHm(t) ? istIso(d, t) : null;
};

export async function raiseRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  if (!cat(str(f, "category")) || !prio(str(f, "priority"))) return { error: "Choose the kind of problem and how urgent it is." };
  const title = str(f, "title");
  if (title.length < 3) return { error: "Say in a few words what is wrong." };
  const facility = intOrNull(str(f, "facility")), asset = intOrNull(str(f, "asset"));
  const location = str(f, "location").slice(0, 200);
  if (!facility && !asset && location.length < 2) return { error: "Choose a room or say where it is." };
  const { data, error } = await a.ldb.rpc("raise_maintenance", {
    p_title: title.slice(0, 160), p_category: str(f, "category"), p_priority: str(f, "priority"), p_description: str(f, "description").slice(0, 2000) || null,
    p_facility: facility, p_hostel_room: null, p_location: location || null, p_asset: asset,
  });
  if (error) return { error: dbError(error) };
  return { ...done("Logged."), go: `/maintenance/${data}` };
}

export async function assignWork(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const who = intOrNull(str(f, "assignee"));
  const vendor = str(f, "vendor").slice(0, 160);
  if (!id) return { error: "Not found." };
  if (!who && !vendor) return { error: "Choose a technician or name a vendor." };
  const { error } = await a.ldb.rpc("assign_work_order", { p_request: id, p_assignee: who, p_vendor: vendor || null, p_due: dueFrom(f), p_note: str(f, "note").slice(0, 1000) || null });
  if (error) return { error: dbError(error) };
  return done(who ? "Assigned; the technician is told." : "Assigned to the vendor.");
}

export async function triage(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id || !cat(str(f, "category")) || !prio(str(f, "priority"))) return { error: "Choose the kind and priority." };
  const { error } = await a.ldb.rpc("maintenance_triage", { p_request: id, p_priority: str(f, "priority"), p_category: str(f, "category"), p_unit: intOrNull(str(f, "zone")) });
  if (error) return { error: dbError(error) };
  return done("Saved; the time to fix follows the new priority.");
}

export async function closeRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const action = str(f, "action");
  if (!id || !["close", "reopen"].includes(action)) return { error: "Not found." };
  const { error } = await a.ldb.rpc("close_maintenance", { p_request: id, p_action: action, p_note: str(f, "note").slice(0, 1000) || null });
  if (error) return { error: dbError(error) };
  return done(action === "close" ? "Closed." : "Reopened.");
}

export async function assignWorkOrder(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const who = intOrNull(str(f, "assignee"));
  const vendor = str(f, "vendor").slice(0, 160);
  if (!id) return { error: "Not found." };
  if (!who && !vendor) return { error: "Choose a technician or name a vendor." };
  const { error } = await a.ldb.rpc("work_order_assign", { p_wo: id, p_assignee: who, p_vendor: vendor || null, p_due: dueFrom(f), p_note: str(f, "note").slice(0, 1000) || null });
  if (error) return { error: dbError(error) };
  return done(who ? "Assigned; the technician is told." : "Assigned to the vendor.");
}

export async function updateWork(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const status = str(f, "status");
  if (!id) return { error: "Not found." };
  if (status && !["assigned", "in_progress", "on_hold", "done", "cancelled"].includes(status)) return { error: "Choose a status." };
  const labour = numOrNull(str(f, "labour")), vendor = numOrNull(str(f, "vendor_cost"));
  if ((labour != null && labour < 0) || (vendor != null && vendor < 0)) return { error: "Costs cannot be negative." };
  const { error } = await a.ldb.rpc("work_order_update", { p_wo: id, p_status: status || null, p_note: str(f, "note").slice(0, 1000) || null, p_labour_cost: labour, p_vendor_cost: vendor });
  if (error) return { error: dbError(error) };
  return done(status === "done" ? "Marked done; whoever reported it is told." : "Saved.");
}

export async function issuePart(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id")), item = intOrNull(str(f, "item"));
  const qty = numOrNull(str(f, "qty"));
  if (!id || !item) return { error: "Choose an item." };
  if (!qty || qty <= 0) return { error: "Enter how many." };
  const { error } = await a.ldb.rpc("work_order_issue_part", { p_wo: id, p_item: item, p_qty: qty, p_note: str(f, "note").slice(0, 200) || null });
  if (error) return { error: dbError(error) };
  return done("Issued from the store.");
}

export async function createWork(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const title = str(f, "title");
  if (title.length < 3) return { error: "Give the work order a title." };
  if (!cat(str(f, "category")) || !prio(str(f, "priority"))) return { error: "Choose the kind and priority." };
  const { data, error } = await a.ldb.rpc("create_work_order", {
    p_unit: intOrNull(str(f, "zone")), p_title: title.slice(0, 200), p_category: str(f, "category"), p_priority: str(f, "priority"),
    p_assignee: intOrNull(str(f, "assignee")), p_vendor: str(f, "vendor").slice(0, 160) || null, p_due: dueFrom(f),
    p_asset: intOrNull(str(f, "asset")), p_facility: intOrNull(str(f, "facility")), p_note: str(f, "note").slice(0, 1000) || null,
  });
  if (error) return { error: dbError(error) };
  return { ...done("Work order created."), go: `/maintenance/work/${data}` };
}

const UNITS = ["day", "week", "month", "year"];
export async function savePm(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const title = str(f, "title");
  const n = intOrNull(str(f, "every_n")), unit = str(f, "every_unit"), next = str(f, "next_due");
  if (title.length < 2) return { error: "Say what is to be done." };
  if (!n || n > 365 || !UNITS.includes(unit)) return { error: "Choose how often." };
  if (!isDay(next)) return { error: "Choose the next due date." };
  if (!cat(str(f, "category"))) return { error: "Choose the kind of work." };
  const lead = intOrNull(str(f, "lead_days")) ?? 0;
  const row = {
    unit_id: intOrNull(str(f, "zone")), title: title.slice(0, 160), category: str(f, "category"), every_n: n, every_unit: unit, next_due: next,
    lead_days: Math.min(60, lead), assignee_staff_id: intOrNull(str(f, "assignee")), vendor: str(f, "vendor").slice(0, 160) || null,
    asset_id: intOrNull(str(f, "asset")), facility_id: intOrNull(str(f, "facility")), active: str(f, "active") !== "off",
  };
  const { error } = id ? await a.ldb.schema("ops").from("pm_schedule").update(row).eq("id", id) : await a.ldb.schema("ops").from("pm_schedule").insert(row);
  if (error) return { error: dbError(error) };
  return id ? { ...done("Saved."), go: "/maintenance/preventive" } : done("Schedule added. Work orders are made on the due dates.");
}

export async function deletePm(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  if (!id) return { error: "Not found." };
  const { error, count } = await a.ldb.schema("ops").from("pm_schedule").delete({ count: "exact" }).eq("id", id);
  if (error) return { error: dbError(error) };
  if (!count) return { error: "You cannot remove this schedule." };
  return done("Schedule removed. Work orders already made stay.");
}

export async function runPmNow(): Promise<ActionResult> {
  const a = await actor();
  const { data, error } = await a.ldb.rpc("pm_run_now");
  if (error) return { error: dbError(error) };
  return done(data ? `${data} work order${data === 1 ? "" : "s"} made.` : "Nothing is due yet.");
}

export async function saveSla(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const category = str(f, "category") || "any";
  const priority = str(f, "priority");
  const hours = numOrNull(str(f, "hours"));
  if (category !== "any" && !cat(category)) return { error: "Choose a kind of work." };
  if (!prio(priority)) return { error: "Choose a priority." };
  if (!hours || hours <= 0 || hours > 8760) return { error: "Hours to fix: a number up to 8760 (a year)." };
  const respond = numOrNull(str(f, "respond"));
  const { error } = await a.ldb.from("sla_policy").upsert({ category, priority, resolve_hours: hours, respond_hours: respond && respond > 0 ? respond : null, school_id: a.school.id },
    { onConflict: "school_id,category,priority" });
  if (error) return { error: dbError(error) };
  return done("Saved. New requests use it; open ones keep their due time.");
}

export async function deleteSla(_: ActionResult, f: FormData): Promise<ActionResult> {
  const a = await actor();
  const id = intOrNull(str(f, "id"));
  const { error } = await a.ldb.from("sla_policy").delete().eq("id", id ?? 0);
  if (error) return { error: dbError(error) };
  return done("Removed; the default applies.");
}

// Photo of the problem: the browser uploads straight to private storage with a short-lived link; then the key is checked
// (sealed to this person, under this campus and the request's zone) and recorded on the request.
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_MAX = 4 * 1024 * 1024;

export async function preparePhoto(requestId: number, contentType: string, size: number): Promise<{ error: string } | { url: string; key: string }> {
  const a = await actor();
  if (!storageReady()) return { error: "File storage is not set up yet." };
  if (!PHOTO_TYPES.includes(contentType)) return { error: "Use a JPEG, PNG or WebP picture." };
  if (!Number.isFinite(size) || size <= 0 || size > PHOTO_MAX) return { error: "The picture can be up to 4 MB." };
  const { data } = await a.ldb.schema("ops").from("maintenance_request").select("id, unit_id").eq("id", requestId).maybeSingle();
  if (!data) return { error: "Request not found." };
  const key = await sealKey(opsKey(a.school.id, "facilities", data.unit_id, contentType), a.userId);
  await noteUpload(a.db, key);
  return { key, url: await presignPut(key, contentType, size) };
}

export async function finishPhoto(requestId: number, key: string): Promise<ActionResult> {
  const a = await actor();
  const { data } = await a.ldb.schema("ops").from("maintenance_request").select("id, unit_id").eq("id", requestId).maybeSingle();
  if (!data || !keyBelongs(key, a.school.id, "facilities", data.unit_id) || !(await issuedTo(key, a.userId))) return { error: "That file does not belong here." };
  const head = await headObject(key);
  if (!head || head.size <= 0 || head.size > PHOTO_MAX || !head.contentType.startsWith("image/")) {
    return { error: "The picture did not arrive. Please try again." + (await discardIssued(key, a.userId)) };
  }
  const { data: old, error } = await a.ldb.rpc("maintenance_set_photo", { p_request: requestId, p_key: key });
  if (error) return { error: dbError(error) + (await discardIssued(key, a.userId)) };
  if (typeof old === "string" && old) await deleteOrQueue(a.db, old);
  return done("Photo added.");
}
