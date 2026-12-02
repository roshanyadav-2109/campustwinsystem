"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { istInput, str } from "@/lib/drive";
import { resultRows, type SheetPreview } from "@/lib/rounds";
import { rulesFromForm } from "@/lib/eligibility";
import { cancelMeeting, createMeeting, moveMeeting } from "@/lib/meeting-server";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;
const same = (a: string | null, b: string | null) => (a ? Date.parse(a) : null) === (b ? Date.parse(b) : null);
const back = (d: number) => revalidatePath(`/office/drives/${d}`, "layout");

export async function saveDrive(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = Number(f.get("id")) || null;
  const { data, error } = await loose(db).rpc("drive_save", {
    p_org: org.id, p_id: id, p_company: Number(f.get("company")) || null,
    p: { title: str(f, "title"), kind: str(f, "kind") || "on_campus", starts_on: str(f, "starts_on"), ends_on: str(f, "ends_on"), venue: str(f, "venue"),
         registration_deadline: istInput(f.get("registration_deadline")) ?? "", public_mode: str(f, "public_mode") || "off", instructions: str(f, "instructions") },
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/drives", "layout");
  if (id) return { ok: "Drive saved." };
  // the first job, typed on the same form (same job_save as the Jobs page); a draft, so eligibility is set before it opens
  const jt = str(f, "job_title");
  if (jt) {
    const kind = str(f, "job_kind") || "job", pay = str(f, "job_pay");
    const { data: jid, error: je } = await loose(db).rpc("job_save", { p_org: org.id, p_id: null, p_company: Number(f.get("company")) || null,
      p: { title: jt, kind, location: "", work_mode: "onsite", ctc_min: "", ctc_max: kind === "internship" ? "" : pay, stipend: kind === "internship" ? pay : "",
           bond_months: "", joining_date: "", openings: "", description: "", referral_note: "", drive_id: String(data) } });
    if (je) return { ok: `Drive planned, but the job was not added: ${friendly(je.message)}`, go: `/office/drives/${data}` };
    return { ok: "Drive and job added. Set the job's eligibility next.", go: `/office/jobs/${jid}` };
  }
  return { ok: "Drive planned. Add its jobs and rounds.", go: `/office/drives/${data}` };
}

// The one-page set-up: drive, first job, its eligibility and rounds in one transaction (plc.drive_setup runs the same checked
// functions as the separate pages; if one part is refused nothing is saved, and the form keeps what was typed).
export async function setupDrive(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const company = Number(f.get("company")) || null;
  if (!company) return { error: "Choose the company." };
  const drive = { title: str(f, "title"), kind: str(f, "kind") || "on_campus", starts_on: str(f, "starts_on"), ends_on: str(f, "ends_on"), venue: str(f, "venue"),
    registration_deadline: istInput(f.get("registration_deadline")) ?? "", public_mode: str(f, "public_mode") || "off", instructions: str(f, "instructions") };
  const jt = str(f, "job_title");
  const job = jt ? { title: jt, kind: str(f, "job_kind") || "job", location: str(f, "location"), work_mode: str(f, "work_mode") || "onsite",
    ctc_min: str(f, "ctc_min"), ctc_max: str(f, "ctc_max"), stipend: str(f, "stipend"), bond_months: "", joining_date: "", openings: str(f, "openings"),
    description: str(f, "description"), referral_note: "" } : null;
  const rounds: Record<string, unknown>[] = [];
  for (let i = 0; i < 10; i++) {
    const name = str(f, `r${i}_name`);
    if (!name) continue;
    rounds.push({ name, kind: str(f, `r${i}_kind`) || "other", mode: str(f, `r${i}_mode`) || "in_person", seq: "", starts_at: istInput(f.get(`r${i}_starts_at`)) ?? "",
      ends_at: "", venue: str(f, `r${i}_venue`), meet_provider: "", meet_url: "", assessment_url: "", elimination: true });
  }
  const rules = job ? rulesFromForm(f) : {};
  const { data, error } = await loose(db).rpc("drive_setup", { p_org: org.id, p_company: company, p_drive: drive, p_job: job, p_rules: rules, p_rounds: rounds });
  if (error) return { error: `Nothing was saved: ${friendly(error.message)}` };
  revalidatePath("/office/drives", "layout");
  revalidatePath("/office/jobs", "layout");
  const r = data as { drive: number; job: number | null; rounds: number };
  return { ok: `Drive saved${r.job ? " with its job" : ""} and ${r.rounds} rounds. Open the job when you are ready.`, go: `/office/drives/${r.drive}` };
}

export async function setDriveStatus(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = Number(f.get("id"));
  const status = str(f, "status");
  const L = loose(db);
  // cancel the calendar events of online rounds first (while the rounds are still readable as scheduled)
  if (status === "cancelled") {
    const { data: rs } = await L.from("round").select("id, meet_provider").eq("drive_id", id).eq("status", "scheduled");
    for (const r of (rs ?? []) as { id: number; meet_provider: string | null }[]) if (r.meet_provider === "google" || r.meet_provider === "teams") await cancelMeeting(L, r.id, null);
  }
  const { error } = await L.rpc("drive_set_status", { p_drive: id, p_status: status, p_reason: str(f, "reason") || null });
  if (error) return { error: friendly(error.message) };
  back(id);
  revalidatePath("/office/drives");
  return { ok: "Drive updated." };
}

export async function saveRound(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const drive = Number(f.get("drive"));
  const id = Number(f.get("id")) || null;
  const meet = str(f, "meet_provider");
  const L = loose(db);
  const { data: before } = id ? await L.from("round").select("starts_at, ends_at, meet_provider").eq("id", id).maybeSingle() : { data: null };
  const { data: rid, error } = await L.rpc("round_save", {
    p_drive: drive, p_id: id,
    p: { name: str(f, "name"), kind: str(f, "kind") || "other", mode: str(f, "mode") || "in_person", seq: str(f, "seq"),
         starts_at: istInput(f.get("starts_at")) ?? "", ends_at: istInput(f.get("ends_at")) ?? "", venue: str(f, "venue"),
         meet_provider: meet, meet_url: str(f, "meet_url"), assessment_url: str(f, "assessment_url"), elimination: f.get("elimination") === "on" },
  });
  if (error) return { error: friendly(error.message) };
  let warn: string | null = null;
  const roundId = Number(rid);
  if (meet === "google" || meet === "teams") {
    if (!before || before.meet_provider !== meet) warn = await createMeeting(L, roundId, null, meet);
    else if (!same(before.starts_at, istInput(f.get("starts_at"))) || !same(before.ends_at, istInput(f.get("ends_at")))) warn = await moveMeeting(L, roundId, null);
  }
  back(drive);
  return warn ? { error: `Round saved, but the video link: ${warn}` } : { ok: "Round saved." };
}

// Copy the rounds of an earlier drive (names, kinds, modes, venues, elimination). Times and video links are not copied.
export async function copyRounds(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const drive = Number(f.get("drive")), from = Number(f.get("from"));
  if (!from) return { error: "Choose the drive to copy from." };
  const L = loose(db);
  const { data: rs } = await L.from("round").select("seq, name, kind, mode, venue, elimination, assessment_url").eq("drive_id", from).neq("status", "cancelled").order("seq").limit(15);
  const list = (rs ?? []) as { seq: number; name: string; kind: string; mode: string; venue: string | null; elimination: boolean; assessment_url: string | null }[];
  if (!list.length) return { error: "That drive has no rounds to copy." };
  let n = 0;
  for (const r of list) {
    const { error } = await L.rpc("round_save", { p_drive: drive, p_id: null, p: { name: r.name, kind: r.kind, mode: r.mode, seq: "", starts_at: "", ends_at: "",
      venue: r.venue ?? "", meet_provider: "", meet_url: "", assessment_url: "", elimination: r.elimination } });
    if (error) { back(drive); return { error: `${n} rounds copied; then: ${friendly(error.message)}` }; }
    n++;
  }
  back(drive);
  return { ok: `${n} rounds copied. Set their times.` };
}

export async function setRoundStatus(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = Number(f.get("id"));
  const status = str(f, "status");
  const L = loose(db);
  if (status === "cancelled") await cancelMeeting(L, id, null);
  const { error } = await L.rpc("round_set_status", { p_round: id, p_status: status });
  if (error) return { error: friendly(error.message) };
  back(Number(f.get("drive")));
  return { ok: "Round updated." };
}

export type SheetState = (SheetPreview & { error?: string; applied_now?: boolean }) | null;

export async function roundResults(_: SheetState, f: FormData): Promise<SheetState> {
  const { db } = await getCtx();
  let text = str(f, "text");
  const file = f.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > 900_000) return { error: "The file is too large (up to 900 KB)." };
    text = await file.text();
  }
  const rows = resultRows(text);
  if (!rows.length) return { error: "Paste or upload the results first." };
  const apply = f.get("apply") === "1";
  const { data, error } = await loose(db).rpc("round_results", { p_round: Number(f.get("round")), p_rows: rows, p_apply: apply });
  if (error) return { error: friendly(error.message) };
  if (apply) back(Number(f.get("drive")));
  return { ...(data as SheetPreview), applied_now: apply };
}

// The office's results list: one menu per applicant still in the drive. Only rows that changed are sent (so students already told
// are not told again); matching by "#<application id>" is plc.round_results' own key, with all of its checks.
export async function gridResults(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const rows: { key: string; result: string }[] = [];
  for (const [k, v] of f.entries()) {
    const m = /^res_(\d+)$/.exec(k);
    if (m && typeof v === "string" && v && v !== str(f, `was_${m[1]}`)) rows.push({ key: `#${m[1]}`, result: v });
  }
  if (!rows.length) return { error: "Nothing changed. Choose a result for at least one student." };
  const { data, error } = await loose(db).rpc("round_results", { p_round: Number(f.get("round")), p_rows: rows.slice(0, 5000), p_apply: true });
  if (error) return { error: friendly(error.message) };
  back(Number(f.get("drive")));
  const d = data as SheetPreview;
  const skipped = d.problems?.length ?? 0;
  return skipped ? { error: `${d.saved ?? 0} saved, ${d.advanced ?? 0} moved on; ${skipped} not saved: ${d.problems!.slice(0, 3).map((p) => p.issue).join("; ")}` }
    : { ok: `${d.saved ?? 0} results saved; ${d.advanced ?? 0} applications moved on.` };
}

export async function makeSlots(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const round = Number(f.get("round"));
  const apps = f.getAll("app").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!apps.length) return { error: "Tick the students who get a slot." };
  const start = istInput(f.get("start"));
  if (!start) return { error: "Give the first slot's start time." };
  const L = loose(db);
  const { data: n, error } = await L.rpc("slots_make", { p_round: round, p_apps: apps, p_start: start, p_minutes: Number(f.get("minutes")) || 30, p_gap: Number(f.get("gap")) || 0, p_panel: str(f, "panel") || null });
  if (error) return { error: friendly(error.message) };
  // video links per slot when the round uses a connected calendar (up to 40 at a time keeps the request short)
  const { data: rd } = await L.from("round").select("mode, meet_provider").eq("id", round).maybeSingle();
  let warn: string | null = null;
  if (rd?.mode === "online" && (rd.meet_provider === "google" || rd.meet_provider === "teams")) {
    const { data: zs } = await L.from("slot").select("id").eq("round_id", round).eq("status", "scheduled").is("meet_url", null).order("starts_at").limit(40);
    for (const z of (zs ?? []) as { id: number }[]) warn = (await createMeeting(L, round, z.id, rd.meet_provider)) ?? warn;
  }
  back(Number(f.get("drive")));
  return warn ? { error: `${n} slots made, but some video links failed: ${warn}` } : { ok: `${n} slots made.` };
}

export async function moveSlot(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = Number(f.get("id"));
  const start = istInput(f.get("start"));
  if (!start) return { error: "Give the new time." };
  const L = loose(db);
  const { error } = await L.rpc("slot_move", { p_slot: id, p_start: start, p_minutes: Number(f.get("minutes")) || 30, p_url: str(f, "url") || null });
  if (error) return { error: friendly(error.message) };
  const warn = str(f, "url") ? null : await moveMeeting(L, Number(f.get("round")), id);
  back(Number(f.get("drive")));
  return warn ? { error: `Slot moved, but the calendar: ${warn}` } : { ok: "Slot moved; the student is told in the app." };
}

export async function cancelSlot(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const id = Number(f.get("id"));
  const L = loose(db);
  await cancelMeeting(L, Number(f.get("round")), id);
  const { error } = await L.rpc("slot_cancel", { p_slot: id });
  if (error) return { error: friendly(error.message) };
  back(Number(f.get("drive")));
  return { ok: "Slot cancelled; the student is told in the app." };
}

export async function advanceRound(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { data, error } = await loose(db).rpc("round_advance", { p_round: Number(f.get("round")) });
  if (error) return { error: friendly(error.message) };
  back(Number(f.get("drive")));
  return { ok: `${data} applications moved on.` };
}

export async function externalStatus(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const ids = f.getAll("ext").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return { error: "Tick the candidates first." };
  const { data, error } = await loose(db).rpc("external_set_status", { p_ids: ids, p_status: str(f, "status") });
  if (error) return { error: friendly(error.message) };
  back(Number(f.get("drive")));
  return { ok: `${data} candidates changed.` };
}

export async function disconnectCalendar(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const { error } = await loose(db).rpc("meeting_disconnect", { p_org: org.id, p_provider: str(f, "provider") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/drives");
  return { ok: "Calendar disconnected." };
}

export type CheckinResult = { ok: boolean; message: string; name?: string; roll?: string; already?: boolean };

/** Venue check-in by the student's code (scanned QR or typed) or by application (manual tick). */
export async function checkIn(round: number, code: string | null, app: number | null): Promise<CheckinResult> {
  const { db } = await getCtx();
  const c = code ? code.trim().toLowerCase() : null;
  if (c !== null && !/^[a-z0-9]{6,16}$/.test(c)) return { ok: false, message: "This is not a check-in code." };
  const { data, error } = await loose(db).rpc("round_checkin", { p_round: round, p_code: c, p_app: app });
  if (error) return { ok: false, message: friendly(error.message) };
  return data as CheckinResult;
}
