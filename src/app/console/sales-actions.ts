"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getConsoleUser, logActivity } from "@/lib/support";
import * as S from "@/lib/sales";
import { lookupAverageFee, feeLookupAvailable } from "@/lib/fee-lookup";

// Sales (migration 1000). Each action asks the database, which checks the console person and (for a CSM) that the lead is theirs.
type R = { ok: boolean; error?: string };
const no: R = { ok: false, error: "Not allowed." };
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (v: string) => (v === "" ? null : Number(v.replace(/,/g, "")));

export type LeadForm = { error?: string } | null;
function leadInput(f: FormData) {
  return {
    institution: str(f, "institution"), type: str(f, "type") || "college", city: str(f, "city"), state: str(f, "state"),
    campuses: str(f, "campuses") || "1", students: str(f, "students"), contact_name: str(f, "contact_name"), contact_email: str(f, "contact_email"),
    contact_phone: str(f, "contact_phone"), products: f.getAll("products").map(String), current_erp: str(f, "current_erp"),
    current_erp_spend: str(f, "current_erp_spend").replace(/,/g, ""), next_follow_up: str(f, "next_follow_up"), owner_officer_id: str(f, "owner_officer_id"),
    avg_fee: str(f, "avg_fee").replace(/,/g, ""),
  };
}

export async function createLead(_p: LeadForm, f: FormData): Promise<LeadForm> {
  const t0 = Date.now();
  const u = await getConsoleUser();
  if (!u) return { error: no.error };
  const t1 = Date.now();
  // the activity line and the save go together (one wait, not two, on the way to the lead's page)
  const [, r] = await Promise.all([logActivity(u, "sales", "create lead"), S.leadCreate(u.email, leadInput(f))]);
  // timings for the Worker's logs (13 Dec: "saving takes about 10 s"; the database part measured 25 ms, so any slowness is read from here)
  console.log(`createLead: sign-in check ${t1 - t0} ms, save + log ${Date.now() - t1} ms`);
  if (r.error || !r.id) return { error: r.error ?? "Could not save." };
  revalidatePath("/console/sales");
  redirect(`/console/sales/leads/${r.id}${r.dup_count ? "?dup=1" : ""}`);
}

export async function updateLead(id: number, _p: LeadForm, f: FormData): Promise<LeadForm> {
  const u = await getConsoleUser();
  if (!u) return { error: no.error };
  const [, r] = await Promise.all([logActivity(u, "sales", "update lead", `lead ${id}`), S.leadUpdate(u.email, id, leadInput(f))]);
  if (r.error) return { error: r.error };
  revalidatePath(`/console/sales/leads/${id}`);
  redirect(`/console/sales/leads/${id}`);
}

export async function setLeadStatus(id: number, status: string, reason: string): Promise<R> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "set lead status", `lead ${id}`);
  const r = await S.leadStatus(u.email, id, status, reason || null);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath(`/console/sales/leads/${id}`); revalidatePath("/console/sales");
  return { ok: true };
}
export async function assignLead(id: number, officer: number | null): Promise<R> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "assign lead", `lead ${id}`);
  const r = await S.leadAssign(u.email, id, officer);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath(`/console/sales/leads/${id}`); revalidatePath("/console/sales");
  return { ok: true };
}
export async function addLeadNote(id: number, body: string): Promise<R> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "add lead note", `lead ${id}`);
  const r = await S.leadNote(u.email, id, body.slice(0, 4000));
  if (r.error) return { ok: false, error: r.error };
  revalidatePath(`/console/sales/leads/${id}`);
  return { ok: true };
}

// The fee lookup: only the button on the lead page runs it, only for a lead the person may open; the database limits how often.
export async function runFeeLookup(id: number): Promise<R> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "run fee lookup", `lead ${id}`);
  if (!feeLookupAvailable()) return { ok: false, error: "The fee lookup is not switched on here. Type the fee in by hand." };
  const gate = await S.feeGate(u.email, id);
  if (gate.error || !gate.institution) return { ok: false, error: gate.error ?? "Not allowed." };
  const sug = await lookupAverageFee(gate.institution, gate.type ?? "college", gate.city ?? null, gate.state ?? null);
  await S.feeRecord(u.email, id, { value: sug.value, detail: sug.detail, sources: sug.sources, confidence: sug.confidence, model: sug.model, error: sug.error, tokens_in: sug.tokens_in, tokens_out: sug.tokens_out });
  revalidatePath(`/console/sales/leads/${id}`);
  return sug.value == null ? { ok: false, error: sug.error ?? "Nothing found." } : { ok: true };
}
export async function confirmFee(id: number, lookup: number | null, value: string): Promise<R> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "confirm fee", `lead ${id}`);
  const n = num(value);
  if (n == null || !isFinite(n)) return { ok: false, error: "Enter the average yearly fee per student." };
  const r = await S.feeConfirm(u.email, id, lookup, n);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath(`/console/sales/leads/${id}`);
  return { ok: true };
}

export async function previewQuote(card: number | null, inputs: S.CalcInput): Promise<{ result?: S.CalcResult; version?: number; error?: string }> {
  const u = await getConsoleUser(); if (!u) return { error: no.error };
  const r = await S.preview(u.email, card, inputs);
  return r.error ? { error: r.error } : { result: r.result, version: r.card_version };
}
export async function saveQuote(lead: number, inputs: S.CalcInput, validUntil: string, number: string | null, card: number | null): Promise<R & { id?: number }> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "save quote", `lead ${lead}`);
  const r = await S.quoteSave(u.email, lead, inputs, validUntil || null, number, card);
  if (r.error || !r.id) return { ok: false, error: r.error ?? "Could not save." };
  revalidatePath(`/console/sales/leads/${lead}`); revalidatePath("/console/sales/quotes"); revalidatePath("/console/sales/approvals");
  return { ok: true, id: r.id };
}
export async function setQuoteStatus(id: number, status: string, reason: string): Promise<R> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "set quote status", `quote ${id}`);
  const r = await S.quoteStatus(u.email, id, status, reason || null);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/console/sales", "layout");
  return { ok: true };
}
export async function decideApproval(id: number, approve: boolean, note: string): Promise<R> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "decide approval", `approval ${id}`);
  const r = await S.approvalDecide(u.email, id, approve, note);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/console/sales", "layout");
  return { ok: true };
}
export async function createRateCard(config: S.Card, effective: string, note: string): Promise<R> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "create rate card");
  const r = await S.cardCreate(u.email, config, effective, note);
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/console/sales/rate-card");
  return { ok: true };
}
