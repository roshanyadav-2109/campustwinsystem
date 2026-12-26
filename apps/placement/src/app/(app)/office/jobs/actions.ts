"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { str } from "@/lib/drive";
import { rulesFromForm } from "@/lib/eligibility";
import { keyRows, parseCsv, type SheetPreview } from "@/lib/rounds";
import type { ActionResult } from "@/components/action-form";

type Prev = ActionResult;

function jobFields(f: FormData) {
  return {
    title: str(f, "title"), kind: str(f, "kind") || "job", location: str(f, "location"), work_mode: str(f, "work_mode") || "onsite",
    ctc_min: str(f, "ctc_min"), ctc_max: str(f, "ctc_max"), stipend: str(f, "stipend"), bond_months: str(f, "bond_months"),
    joining_date: str(f, "joining_date"), openings: str(f, "openings"), description: str(f, "description"), referral_note: str(f, "referral_note"),
    drive_id: str(f, "drive_id"),
  };
}

export async function saveJob(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = Number(f.get("id")) || null;
  const { data, error } = await loose(db).rpc("job_save", { p_org: org.id, p_id: id, p_company: Number(f.get("company")) || null, p: jobFields(f) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/jobs", "layout");
  return id ? { ok: "Job saved." } : { ok: "Job added. Set its eligibility next.", go: `/office/jobs/${data}` };
}

export async function setJobStatus(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("job_set_status", { p_job: Number(f.get("id")), p_status: str(f, "status") });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/jobs", "layout");
  return { ok: "Job updated." };
}

export async function deleteJob(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("job_delete", { p_job: Number(f.get("id")) });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/jobs", "layout");
  return { ok: "Job deleted.", go: "/office/jobs" };
}

export async function saveRules(_: Prev, f: FormData): Promise<ActionResult> {
  const { db } = await getCtx();
  const { error } = await loose(db).rpc("eligibility_save", { p_job: Number(f.get("id")), p_rules: rulesFromForm(f) });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/office/jobs/${Number(f.get("id"))}`);
  return { ok: "Eligibility saved." };
}

export type Preview = { error?: string; eligible?: number; excluded?: number; total?: number; by_rule?: Record<string, number>;
  rows?: { student_id: number; name: string; roll: string; programme: string | null; branch: string | null; batch: number | null; status: string; failed: string[] }[] } | null;

export async function previewRules(_: Preview, f: FormData): Promise<Preview> {
  const { db } = await getCtx();
  const { data, error } = await loose(db).rpc("eligibility_preview", { p_job: Number(f.get("id")), p_rules: rulesFromForm(f), p_limit: 200 });
  if (error) return { error: friendly(error.message) };
  return data as Preview;
}

export async function setOverride(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const roll = str(f, "roll");
  const { data: s } = await loose(db).from("student").select("id").eq("org_id", org.id).ilike("roll_number", roll.replace(/[%_]/g, "")).maybeSingle();
  if (!s) return { error: "No student with this roll number." };
  const kind = str(f, "kind");
  const { error } = await loose(db).rpc("eligibility_override_set", { p_job: Number(f.get("id")), p_student: s.id, p_kind: kind === "clear" ? null : kind, p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/office/jobs/${Number(f.get("id"))}`);
  return { ok: kind === "clear" ? "Override removed." : "Override saved." };
}

export async function saveFlag(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const label = str(f, "label");
  const key = str(f, "key") || label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  const { error } = await loose(db).rpc("flag_def_save", { p_org: org.id, p_key: key, p_label: label, p_delete: f.get("delete") === "1" });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/office/jobs");
  return { ok: f.get("delete") === "1" ? "Flag removed." : "Flag saved." };
}

// Sets or clears a flag for the students listed by roll number (one per line or comma separated).
export async function setFlagStudents(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const rolls = [...new Set(parseCsv(str(f, "rolls")).flat().map((x) => x.trim()).filter(Boolean))].slice(0, 5000);
  if (!rolls.length) return { error: "List the roll numbers." };
  const ids: number[] = [];
  for (let i = 0; i < rolls.length; i += 500) {
    const { data } = await loose(db).from("student").select("id").eq("org_id", org.id).in("roll_number", rolls.slice(i, i + 500));
    ids.push(...((data ?? []) as { id: number }[]).map((x) => x.id));
  }
  const { data, error } = await loose(db).rpc("student_flag_set", { p_org: org.id, p_key: str(f, "key"), p_students: ids, p_on: f.get("on") === "1" });
  if (error) return { error: friendly(error.message) };
  return { ok: `${data ?? 0} students changed (${rolls.length - ids.length} roll numbers not found or not in your scope).` };
}

export async function officeRegister(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const rolls = [...new Set(parseCsv(str(f, "rolls")).flat().map((x) => x.trim()).filter(Boolean))].slice(0, 2000);
  if (!rolls.length) return { error: "List the roll numbers." };
  const ids: number[] = [];
  for (let i = 0; i < rolls.length; i += 500) {
    const { data: st } = await loose(db).from("student").select("id").eq("org_id", org.id).in("roll_number", rolls.slice(i, i + 500));
    ids.push(...((st ?? []) as { id: number }[]).map((x) => x.id));
  }
  const { data, error } = await loose(db).rpc("office_register", { p_job: Number(f.get("id")), p_students: ids, p_reason: str(f, "reason") });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/office/jobs/${Number(f.get("id"))}`);
  const r = data as { added: number; not_eligible: number };
  return { ok: `${r.added} registered; ${r.not_eligible} not eligible; ${rolls.length - ids.length} roll numbers not found.` };
}

export async function setAppStatus(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const ids = f.getAll("app").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return { error: "Tick the applications first." };
  if (str(f, "status") === "offered") {
    // one offer per ticked application through plc.record_offer (same checks as recording them one by one); the job gives title and kind
    const raw = str(f, "ctc").replace(/[,\s]/g, "");
    if (raw && !/^\d{1,10}(\.\d{1,2})?$/.test(raw)) return { error: "Offer: enter the CTC as an amount in rupees." };
    const acceptBy = /^\d{4}-\d{2}-\d{2}$/.test(str(f, "accept_by")) ? str(f, "accept_by") : null;
    const { data, error } = await loose(db).rpc("record_offers_bulk", { p_org: org.id, p_apps: ids.slice(0, 200), p_ctc: raw ? Number(raw) : null,
      p_offered_on: null, p_accept_by: acceptBy, p_joining: null, p_location: null, p_note: null });
    if (error) return { error: friendly(error.message) };
    revalidatePath(`/office/jobs/${Number(f.get("job"))}`);
    revalidatePath("/office/offers", "layout");
    const r = data as { recorded: number; problems: { application: number; issue: string }[] };
    if (r.problems.length) return { error: `${r.recorded} offers recorded; ${r.problems.length} not: ${[...new Set(r.problems.map((p) => friendly(p.issue)))].slice(0, 3).join("; ")}` };
    return { ok: `${r.recorded} offers recorded. The students see them under My offers.` };
  }
  const { data, error } = await loose(db).rpc("application_set_status", { p_apps: ids, p_status: str(f, "status"), p_reason: str(f, "reason") || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/office/jobs/${Number(f.get("job"))}`);
  return { ok: `${data} applications changed.` };
}

export type SheetState = (SheetPreview & { error?: string; applied_now?: boolean }) | null;

// Shortlist (or reject) from a sheet of roll numbers or emails. First press previews; "Apply" saves.
export async function shortlistSheet(_: SheetState, f: FormData): Promise<SheetState> {
  const { db } = await getCtx();
  let text = str(f, "text");
  const file = f.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > 900_000) return { error: "The file is too large (up to 900 KB)." };
    text = await file.text();
  }
  const rows = keyRows(text);
  if (!rows.length) return { error: "Paste or upload the list first." };
  const apply = f.get("apply") === "1";
  const { data, error } = await loose(db).rpc("shortlist_sheet", { p_job: Number(f.get("job")), p_rows: rows, p_status: str(f, "status") || "shortlisted", p_apply: apply });
  if (error) return { error: friendly(error.message) };
  if (apply) revalidatePath(`/office/jobs/${Number(f.get("job"))}`);
  return { ...(data as SheetPreview), applied_now: apply };
}

// TPO head or a coordinator for that company, once a day per job; the database decides (1102).
export async function remindEligible(_: Prev, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const id = Number(f.get("id"));
  const { data, error } = await loose(db).rpc("job_remind", { p_org: org.id, p_job: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/office/jobs/${id}`);
  return { ok: `Reminder sent to ${data} student${data === 1 ? "" : "s"}.` };
}
