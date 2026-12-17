"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { fromLocalInput } from "@/lib/leads";
import { parseCsv } from "@/lib/csv";
import { SEAT_CATS, TIE_BREAKS } from "@/lib/selection";
import type { ActionResult } from "@/components/action-form";

// Selection (1045). The database decides who may do each thing (head, panel, counsellor); these only check the form and pass it on.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (v: string) => (v === "" ? null : Number(v));
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^[0-9_]+/, "").slice(0, 28) || "line";

// ------------------------------------------------------------------ tests and interviews
export async function saveSlot(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head sets up tests and interviews." };
  const id = str(f, "id");
  const kind = str(f, "kind");
  if (!["test", "interview", "gd"].includes(kind)) return { error: "Choose test, interview or group discussion." };
  const title = str(f, "title");
  if (title.length < 2) return { error: "Give it a name." };
  const starts = fromLocalInput(str(f, "starts_at"));
  if (!starts) return { error: "Enter the start date and time." };
  const endRaw = str(f, "ends_at");
  const ends = endRaw ? fromLocalInput(endRaw) : null;
  if (endRaw && !ends) return { error: "Enter the end time again." };
  const capacity = Number(str(f, "capacity"));
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 5000) return { error: "Places must be a number from 1 to 5000." };
  const link = str(f, "online_link");
  if (link && !/^https:\/\/\S{3,400}$/.test(link)) return { error: "The online link must start with https://" };
  const labels = f.getAll("crit_label").map(String), keys = f.getAll("crit_key").map(String), maxes = f.getAll("crit_max").map(String);
  const criteria: { key: string; label: string; max: number }[] = [];
  const used = new Set<string>();
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i].trim();
    if (!label && !maxes[i]?.trim()) continue;
    const max = Number(maxes[i]);
    if (label.length < 2) return { error: "Name each scorecard line that has a maximum." };
    if (!(max > 0 && max <= 1000)) return { error: `Give "${label}" a maximum mark from 1 to 1000.` };
    let key = /^[a-z][a-z0-9_]{0,29}$/.test(keys[i] ?? "") ? keys[i] : slug(label);
    for (let n = 2; used.has(key); n++) key = `${slug(label).slice(0, 26)}_${n}`;
    used.add(key);
    criteria.push({ key, label: label.slice(0, 80), max });
  }
  if (!criteria.length) criteria.push({ key: "overall", label: "Overall", max: 100 });
  const p = {
    id: id || null, kind, programme_id: str(f, "programme_id") || null, title: title.slice(0, 120), starts_at: starts, ends_at: ends,
    venue: str(f, "venue").slice(0, 200), online_link: link, capacity, panel: f.getAll("panel").map(String).filter((x) => /^[0-9a-f-]{36}$/i.test(x)),
    criteria, is_open: f.get("is_open") === "on",
  };
  const { data, error } = await loose(ctx.db).rpc("save_slot", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/selection/slots");
  if (id) revalidatePath(`/selection/slots/${id}`);
  return id ? { ok: "Saved." } : { ok: "Added.", go: `/selection/slots/${data}` };
}

export async function deleteSlot(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head removes a slot." };
  const id = Number(f.get("id"));
  if (!Number.isInteger(id) || id <= 0) return { error: "Slot not found." };
  const { error } = await loose(ctx.db).rpc("delete_slot", { p_org: ctx.org.id, p_slot: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/selection/slots");
  return { ok: "Removed.", go: "/selection/slots" };
}

export async function markAttendance(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const booking = Number(f.get("booking")), slot = Number(f.get("slot"));
  if (!Number.isInteger(booking) || booking <= 0) return { error: "Booking not found." };
  const { error } = await loose(ctx.db).rpc("mark_attendance", { p_org: ctx.org.id, p_booking: booking, p_attended: f.get("attended") === "1" });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/selection/slots/${slot}`);
  return { ok: "Saved." };
}

export async function saveScore(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const app = Number(f.get("application")), slot = Number(f.get("slot"));
  const kind = str(f, "kind");
  if (!Number.isInteger(app) || app <= 0 || !["test", "interview", "gd"].includes(kind)) return { error: "Applicant not found." };
  const marks: Record<string, number> = {};
  for (const [k, v] of f.entries()) {
    if (!k.startsWith("m_")) continue;
    const s = String(v).trim();
    if (s === "" || !Number.isFinite(Number(s))) return { error: "Give a mark on every line." };
    marks[k.slice(2)] = Number(s);
  }
  if (!Object.keys(marks).length) return { error: "Give a mark on every line." };
  const { data, error } = await loose(ctx.db).rpc("save_score", { p_org: ctx.org.id, p_app: app, p: { kind, marks, remarks: str(f, "remarks").slice(0, 1000) } });
  if (error) return { error: friendly(error.message) };
  if (slot > 0) revalidatePath(`/selection/slots/${slot}`);
  revalidatePath(`/applications/${app}`);
  return { ok: `Saved: ${data}%.` };
}

// From the application page.
export async function bookSlot(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const app = Number(f.get("application")), slot = Number(f.get("slot"));
  if (!Number.isInteger(app) || app <= 0) return { error: "Application not found." };
  if (!Number.isInteger(slot) || slot <= 0) return { error: "Choose a slot." };
  const { error } = await loose(ctx.db).rpc("book_slot", { p_org: ctx.org.id, p_app: app, p_slot: slot });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/applications/${app}`);
  revalidatePath("/selection/slots", "layout");
  return { ok: "Booked." };
}

export async function cancelBooking(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const booking = Number(f.get("booking")), app = Number(f.get("application"));
  if (!Number.isInteger(booking) || booking <= 0) return { error: "Booking not found." };
  const { error } = await loose(ctx.db).rpc("cancel_booking", { p_org: ctx.org.id, p_booking: booking });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/applications/${app}`);
  revalidatePath("/selection/slots", "layout");
  return { ok: "Booking cancelled." };
}

// ------------------------------------------------------------------ merit rules
export async function saveRule(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head sets merit rules." };
  const prog = Number(f.get("programme_id"));
  if (!Number.isInteger(prog) || prog <= 0) return { error: "Programme not found." };
  const w: Record<string, number> = {};
  for (const k of ["w_last_exam", "w_entrance", "w_test", "w_interview", "w_gd"]) {
    const v = Number(str(f, k) || "0");
    if (!(v >= 0 && v <= 100)) return { error: "Each weight is a percent from 0 to 100." };
    w[k] = v;
  }
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  if (total <= 0) return { error: "At least one weight must be above 0." };
  if (Math.abs(total - 100) > 0.01) return { error: `The weights add up to ${Math.round(total * 100) / 100}. They must add up to 100.` };
  const entranceMax = num(str(f, "entrance_max"));
  if (w.w_entrance > 0 && !(entranceMax && entranceMax > 0)) return { error: "Enter the highest entrance score possible." };
  const minAll = num(str(f, "min_last_exam"));
  if (minAll != null && !(minAll >= 0 && minAll <= 100)) return { error: "The lowest last-exam percent is from 0 to 100." };
  const byCat: Record<string, number> = {};
  for (const c of ["general", "obc", "sc", "st", "ews"]) {
    const v = num(str(f, `min_${c}`));
    if (v == null) continue;
    if (!(v >= 0 && v <= 100)) return { error: "A category's lowest percent is from 0 to 100." };
    byCat[c] = v;
  }
  const allowed = TIE_BREAKS.map(([k]) => k);
  const ties: string[] = [];
  for (let i = 0; i < 7; i++) { const t = str(f, `tie_${i}`); if (t && allowed.includes(t) && !ties.includes(t)) ties.push(t); }
  const p = { ...w, entrance_max: entranceMax, min_last_exam: minAll, min_by_category: byCat, only_verified: f.get("only_verified") === "on", needs_fee: f.get("needs_fee") === "on", needs_docs: f.get("needs_docs") === "on", tie_breaks: ties };
  const { error } = await loose(ctx.db).rpc("save_merit_rule", { p_org: ctx.org.id, p_programme: prog, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/selection/rules");
  return { ok: "Saved." };
}

// ------------------------------------------------------------------ seats
export async function saveSeat(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes seats." };
  const category = str(f, "category"), seats = Number(str(f, "seats"));
  if (!SEAT_CATS.some(([k]) => k === category)) return { error: "Choose the seat category." };
  if (!Number.isInteger(seats) || seats < 0 || seats > 20000) return { error: "Seats must be a whole number." };
  const id = str(f, "id");
  const p = { id: id || null, programme_id: str(f, "programme_id"), quota: str(f, "quota"), category, seats, supernumerary: f.get("supernumerary") === "on", note: str(f, "note").slice(0, 200) };
  const { error } = await loose(ctx.db).rpc("save_seat", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/selection/seats");
  return { ok: id ? "Saved." : "Added." };
}

export async function deleteSeat(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes seats." };
  const id = Number(f.get("id"));
  if (!Number.isInteger(id) || id <= 0) return { error: "Seat row not found." };
  const { error } = await loose(ctx.db).rpc("delete_seat", { p_org: ctx.org.id, p_id: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/selection/seats");
  return { ok: "Removed." };
}

export async function seatPreset(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes seats." };
  const prog = Number(f.get("programme_id")), intake = Number(str(f, "intake"));
  if (!Number.isInteger(prog) || prog <= 0) return { error: "Programme not found." };
  if (!Number.isInteger(intake) || intake < 1 || intake > 20000) return { error: "Enter the total intake." };
  const { data, error } = await loose(ctx.db).rpc("seat_preset", { p_org: ctx.org.id, p_programme: prog, p_quota: str(f, "quota") || "institute", p_intake: intake, p_tfws: f.get("tfws") === "on" });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/selection/seats");
  return { ok: `${data ?? 0} rows filled.` };
}

// ------------------------------------------------------------------ rounds
export async function newRound(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head runs merit rounds." };
  const prog = Number(f.get("programme_id")), kind = str(f, "kind");
  if (!Number.isInteger(prog) || prog <= 0) return { error: "Choose a programme." };
  if (!["merit", "spot"].includes(kind)) return { error: "Choose merit list or spot round." };
  const { data, error } = await loose(ctx.db).rpc("new_round", { p_org: ctx.org.id, p_programme: prog, p_quota: str(f, "quota") || "institute", p_kind: kind });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/selection/rounds");
  return { ok: "Round made.", go: `/selection/rounds/${data}` };
}

export async function roundAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head runs merit rounds." };
  const id = Number(f.get("round")), what = str(f, "what");
  if (!Number.isInteger(id) || id <= 0) return { error: "Round not found." };
  const fn = { compute: "compute_round", publish: "publish_round", close: "close_round", delete: "delete_round" }[what];
  if (!fn) return { error: "Unknown action." };
  const { error } = await loose(ctx.db).rpc(fn, { p_org: ctx.org.id, p_round: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/selection/rounds", "layout");
  revalidatePath("/applications", "layout");
  if (what === "delete") return { ok: "Round deleted.", go: "/selection/rounds" };
  return { ok: { compute: "List made again.", publish: "Published. Applicants can see it.", close: "Round closed." }[what] };
}

// ------------------------------------------------------------------ state counselling (CAP)
export type CapImportResult = { error?: string; ok?: string; errors?: { row: number; error: string }[] } | null;
const CAP_COLS: Record<string, string> = {
  cap_ref: "cap_ref", cap_id: "cap_ref", cap_no: "cap_ref", reference: "cap_ref", full_name: "full_name", name: "full_name", student_name: "full_name", email: "email",
  phone: "phone", mobile: "phone", dob: "dob", date_of_birth: "dob", category: "category", seat_category: "seat_category", quota: "quota", score: "score", marks: "score",
};

export async function importCap(_: CapImportResult, f: FormData): Promise<CapImportResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head imports allotment lists." };
  const prog = Number(f.get("programme_id")), label = str(f, "round_label");
  if (!Number.isInteger(prog) || prog <= 0) return { error: "Choose a programme." };
  if (!label) return { error: "Name the counselling round, for example Round 1." };
  const file = f.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose a CSV file." };
  if (file.size > 2_000_000) return { error: "The file is larger than 2 MB. Split it." };
  const rows = parseCsv((await file.text()).replace(/^\uFEFF/, ""));
  if (rows.length < 2) return { error: "The file has no rows under the heading row." };
  const head = rows[0].map((h) => CAP_COLS[h.trim().toLowerCase().replace(/[\s-]+/g, "_")] ?? null);
  if (!head.includes("cap_ref") || !head.includes("full_name")) return { error: "The heading row needs cap_ref and full_name columns." };
  const list = rows.slice(1, 3001).map((r) => Object.fromEntries(head.map((k, i) => [k, (r[i] ?? "").trim()]).filter(([k, v]) => k && v)));
  const { data, error } = await loose(ctx.db).rpc("import_cap", { p_org: ctx.org.id, p_programme: prog, p_round_label: label.slice(0, 40), p_rows: list, p_file: file.name.slice(0, 120) });
  if (error) return { error: friendly(error.message) };
  const d = (data ?? {}) as { added?: number; matched?: number; errors?: { row: number; error: string }[] };
  revalidatePath("/selection/cap");
  return { ok: `${d.added ?? 0} added, ${d.matched ?? 0} matched to an application or enquiry.`, errors: (d.errors ?? []).map((e) => ({ row: e.row + 1, error: e.error })) };
}

export async function setCapStatus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isCounsellor) return { error: "Only counsellors and admissions heads change this." };
  const id = Number(f.get("id")), status = str(f, "status");
  if (!Number.isInteger(id) || id <= 0 || !["allotted", "reported", "not_reported", "cancelled"].includes(status)) return { error: "Allotment not found." };
  const { error } = await loose(ctx.db).rpc("set_cap_status", { p_org: ctx.org.id, p_id: id, p_status: status });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/selection/cap");
  revalidatePath("/selection/seats");
  return { ok: "Saved." };
}
