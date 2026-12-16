"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { fromLocalInput } from "@/lib/leads";
import type { ActionResult } from "@/components/action-form";

// Enquiry work (package B). Every write is a database function that checks the role, the scope and the plan itself (1041);
// the checks here only give clearer messages. Actions never redirect (it hangs on Workers): they return { go }.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const UUID = /^[0-9a-f-]{36}$/i;
const id = (v: string) => (/^\d{1,18}$/.test(v) ? Number(v) : null);

// The enquiry fields typed on the new-enquiry and edit forms.
function leadFields(f: FormData) {
  const p: Record<string, unknown> = {};
  for (const k of ["full_name", "phone", "alt_phone", "email", "city", "state", "dob", "parent_name", "last_exam", "last_exam_pct",
                   "entrance_exam", "entrance_score", "programme_id", "programme2_id", "source_id", "referred_by", "temperature"]) {
    if (f.has(k)) p[k] = str(f, k);
  }
  if (f.has("result_awaited_shown")) p.result_awaited = f.get("result_awaited") === "on";
  if (f.has("next_follow_up_at")) p.next_follow_up_at = fromLocalInput(str(f, "next_follow_up_at"));
  return p;
}

export async function addLead(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isCounsellor) return { error: "Only counsellors and admissions heads add enquiries." };
  const p = leadFields(f);
  if (!String(p.full_name ?? "")) return { error: "Enter the student's name." };
  if (!String(p.phone ?? "") && !String(p.email ?? "")) return { error: "Enter a phone number or an email." };
  if (f.get("consent") !== "on") return { error: "Ask for consent to contact and tick the box before saving." };
  p.consent = true;
  p.force = f.get("force") === "1";
  const owner = str(f, "owner_id");
  if (owner && UUID.test(owner)) p.owner_id = owner;
  const note = str(f, "note");
  if (note) p.note = note.slice(0, 1000);
  const { data, error } = await loose(ctx.db).rpc("add_lead", { p_org: ctx.org.id, p });
  if (error) {
    const dup = /DUPLICATE:(\S+)/.exec(error.message);
    if (dup) return { error: `This phone or email already has an open enquiry (${dup[1]}). Open it from All enquiries, or tick "Save as a separate enquiry" if this is a different person.` };
    return { error: friendly(error.message) };
  }
  revalidatePath("/", "layout");
  return { go: `/leads/${(data as { id: number }).id}` };
}

export async function updateLead(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const lead = id(str(f, "lead"));
  if (!lead) return { error: "Enquiry not found." };
  const { error } = await loose(ctx.db).rpc("update_lead", { p_org: ctx.org.id, p_lead: lead, p: leadFields(f) });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/leads/${lead}`);
  return { ok: "Saved." };
}

export async function logActivity(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const lead = id(str(f, "lead"));
  if (!lead) return { error: "Enquiry not found." };
  const kind = str(f, "kind");
  const p: Record<string, unknown> = { kind, note: str(f, "note").slice(0, 1000) || null };
  if (kind === "call") p.outcome = str(f, "outcome") || null;
  const next = str(f, "next_follow_up_at");
  if (f.get("no_follow_up") === "on") p.clear_follow_up = true;
  else if (next) {
    const ts = fromLocalInput(next);
    if (!ts) return { error: "Choose the date and time of the next follow-up." };
    p.next_follow_up_at = ts;
  }
  const temp = str(f, "temperature");
  if (temp) p.temperature = temp;
  const { error } = await loose(ctx.db).rpc("log_activity", { p_org: ctx.org.id, p_lead: lead, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/leads/${lead}`);
  revalidatePath("/queue");
  return { ok: "Logged." };
}

export async function setStage(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const lead = id(str(f, "lead"));
  if (!lead) return { error: "Enquiry not found." };
  const stage = str(f, "stage");
  const { error } = await loose(ctx.db).rpc("set_stage", {
    p_org: ctx.org.id, p_lead: lead, p_stage: stage, p_lost_reason: stage === "lost" ? str(f, "lost_reason") || null : null,
    p_lost_to: stage === "lost" ? str(f, "lost_to") || null : null, p_note: str(f, "note") || null,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/leads/${lead}`);
  return { ok: "Stage changed." };
}

// Head: assign the ticked enquiries (or one) to a counsellor; empty = unassign.
export async function assignLeads(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const ids = f.getAll("lead").map((v) => id(String(v))).filter((x): x is number => !!x);
  if (!ids.length) return { error: "Tick at least one enquiry." };
  const owner = str(f, "owner_id");
  if (owner && !UUID.test(owner)) return { error: "Choose a counsellor." };
  const { data, error } = await loose(ctx.db).rpc("assign_leads", { p_org: ctx.org.id, p_leads: ids, p_owner: owner || null });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: `${data ?? 0} assigned.` };
}

// Counsellor: take an unassigned enquiry.
export async function takeLead(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const lead = id(str(f, "lead"));
  if (!lead) return { error: "Enquiry not found." };
  const { data, error } = await loose(ctx.db).rpc("assign_leads", { p_org: ctx.org.id, p_leads: [lead], p_owner: ctx.userId });
  if (error) return { error: friendly(error.message) };
  revalidatePath(`/leads/${lead}`);
  return data ? { ok: "It is yours now." } : { error: "Someone else has it already." };
}

export async function mergeLeads(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const keep = id(str(f, "keep")), drop = id(str(f, "drop"));
  if (!keep || !drop) return { error: "Choose the two enquiries." };
  const { error } = await loose(ctx.db).rpc("merge_leads", { p_org: ctx.org.id, p_keep: keep, p_drop: drop });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Merged." };
}

// ------------------------------------------------------------------ import (head)
// A small CSV reader: commas, quotes with "" inside, CR/LF. The first row names the columns.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
const COLUMNS: Record<string, string> = {
  name: "full_name", full_name: "full_name", student_name: "full_name", phone: "phone", mobile: "phone", email: "email", city: "city", state: "state",
  programme: "programme_code", programme_code: "programme_code", course: "programme_code", source: "source_name", source_name: "source_name", note: "note", remarks: "note",
};

export type ImportResult = { error?: string; ok?: string; added?: number; repeat?: number; errors?: { row: number; error: string }[] } | null;

export async function importLeads(_: ImportResult, f: FormData): Promise<ImportResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head imports enquiries." };
  const file = f.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose a CSV file." };
  if (file.size > 2_000_000) return { error: "The file is larger than 2 MB. Split it." };
  if (f.get("consent") !== "on") return { error: "Confirm that the people in this file agreed to be contacted." };
  const rows = parseCsv((await file.text()).replace(/^﻿/, ""));
  if (rows.length < 2) return { error: "The file has no rows under the heading row." };
  const head = rows[0].map((h) => COLUMNS[h.trim().toLowerCase().replace(/[\s-]+/g, "_")] ?? null);
  if (!head.includes("full_name") || (!head.includes("phone") && !head.includes("email"))) return { error: "The heading row needs name and phone (or email) columns." };
  const list = rows.slice(1, 2001).map((r) => Object.fromEntries(head.map((k, i) => [k, (r[i] ?? "").trim()]).filter(([k, v]) => k && v)));
  const { data, error } = await loose(ctx.db).rpc("import_leads", { p_org: ctx.org.id, p_rows: list, p_file: file.name.slice(0, 120) });
  if (error) return { error: friendly(error.message) };
  const d = data as { added: number; repeat: number; errors: { row: number; error: string }[] };
  revalidatePath("/", "layout");
  return { ok: `${d.added} added, ${d.repeat} already enquired.`, added: d.added, repeat: d.repeat, errors: (d.errors ?? []).map((e) => ({ row: e.row + 1, error: e.error })) };
}

export async function importLegacy(): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head copies the old enquiries." };
  const { data, error } = await loose(ctx.db).rpc("import_legacy", { p_org: ctx.org.id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: `${data ?? 0} old enquiries copied.` };
}
