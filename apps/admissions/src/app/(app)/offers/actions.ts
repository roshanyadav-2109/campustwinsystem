"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { QUOTAS, SEAT_CATS } from "@/lib/selection";
import type { ActionResult } from "@/components/action-form";

// Offers, requests, admit, original documents and offer settings (1046). The database decides who may do each thing; these check the form and pass it on.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const id = (f: FormData, k: string) => { const n = Number(f.get(k)); return Number.isInteger(n) && n > 0 ? n : 0; };
const money = (v: string) => (v === "" ? null : /^\d{1,8}$/.test(v) ? Number(v) : NaN);
const day = (v: string) => (v === "" ? null : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "bad");
function refresh(app?: number, offer?: number) {
  revalidatePath("/offers", "layout");
  revalidatePath("/applications", "layout");
  if (app) revalidatePath(`/applications/${app}`);
  if (offer) revalidatePath(`/offers/${offer}`);
}

export async function makeOffer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head makes offers." };
  const app = id(f, "application"), prog = id(f, "programme_id");
  if (!app) return { error: "Application not found." };
  if (!prog) return { error: "Choose the programme." };
  const quota = str(f, "quota"), cat = str(f, "seat_category");
  if (!QUOTAS.some(([v]) => v === quota)) return { error: "Choose the quota." };
  if (!SEAT_CATS.some(([v]) => v === cat)) return { error: "Choose the seat category." };
  const exp = day(str(f, "expires_on")), fee = money(str(f, "accept_fee")), conc = money(str(f, "concession"));
  if (exp === "bad") return { error: "Enter the last date to accept again." };
  if (Number.isNaN(fee) || Number.isNaN(conc)) return { error: "Enter amounts in whole rupees." };
  const p = { application_id: app, programme_id: prog, quota, seat_category: cat, expires_on: exp, accept_fee: fee, scholarship: str(f, "scholarship").slice(0, 200), concession: conc, letter_note: str(f, "letter_note").slice(0, 1000) };
  const { data, error } = await loose(ctx.db).rpc("make_offer", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  refresh(app);
  return { ok: "Offer made.", go: `/offers/${data}` };
}

export async function offersFromRound(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head makes offers." };
  const round = id(f, "round"), exp = day(str(f, "expires_on"));
  if (!round) return { error: "Round not found." };
  if (exp === "bad") return { error: "Enter the last date to accept again." };
  const { data, error } = await loose(ctx.db).rpc("offers_from_round", { p_org: ctx.org.id, p_round: round, p_expires_on: exp });
  if (error) return { error: friendly(error.message) };
  refresh();
  revalidatePath(`/selection/rounds/${round}`);
  return { ok: `${Number(data ?? 0)} ${Number(data) === 1 ? "offer" : "offers"} made.` };
}

export async function offerAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const offer = id(f, "offer"), what = str(f, "what"), note = str(f, "note").slice(0, 300);
  if (!offer) return { error: "Offer not found." };
  let fn: string, args: Record<string, unknown> = { p_org: ctx.org.id, p_offer: offer }, done: string;
  if (what === "approve") { if (!ctx.isHead) return { error: "Only an admissions head approves offers." }; fn = "approve_offer"; done = "Offer approved."; }
  else if (what === "withdraw") {
    if (!ctx.isHead) return { error: "Only an admissions head withdraws offers." };
    if (note.length < 3) return { error: "Say why the offer is withdrawn." };
    fn = "withdraw_offer"; args = { ...args, p_note: note }; done = "Offer withdrawn.";
  } else if (what === "accept") { if (!ctx.isCounsellor) return { error: "Only counsellors and admissions heads record an acceptance." }; fn = "accept_at_office"; done = "Acceptance recorded."; }
  else return { error: "Unknown action." };
  const { error } = await loose(ctx.db).rpc(fn, args);
  if (error) return { error: friendly(error.message) };
  refresh(id(f, "application"), offer);
  return { ok: done };
}

// Admit into CampusTwin. A "DUPLICATE:" error is passed through as it is, so the screen can offer to admit anyway.
export async function admitOffer(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head admits students." };
  const offer = id(f, "offer"), section = id(f, "section_id"), no = str(f, "admission_no"), roll = str(f, "roll");
  if (!offer) return { error: "Offer not found." };
  if (!section) return { error: "Choose the section." };
  if (!no || no.length > 30) return { error: "Enter an admission number (up to 30 characters)." };
  if (roll && !/^\d{1,4}$/.test(roll)) return { error: "Roll number must be a number from 1 to 9999." };
  const p = { offer_id: offer, section_id: section, admission_no: no, roll: roll || null, allow_duplicate: f.get("allow_duplicate") === "1" };
  const { error } = await loose(ctx.db).rpc("admit", { p_org: ctx.org.id, p });
  if (error) return { error: error.message.startsWith("DUPLICATE:") ? error.message.slice(0, 300) : friendly(error.message) };
  refresh(id(f, "application"), offer);
  return { ok: "Admitted into CampusTwin." };
}

export async function decideRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head decides requests." };
  const req = id(f, "request"), approve = str(f, "decision") !== "reject", note = str(f, "note").slice(0, 500);
  if (!req) return { error: "Request not found." };
  if (!approve && note.length < 3) return { error: "Say why, for the applicant." };
  const amt = money(str(f, "amount"));
  if (Number.isNaN(amt)) return { error: "Enter the refund amount in whole rupees." };
  const { error } = await loose(ctx.db).rpc("decide_request", { p_org: ctx.org.id, p_request: req, p_approve: approve, p_note: note, p_amount: approve ? amt : null });
  if (error) return { error: friendly(error.message) };
  refresh(id(f, "application"));
  return { ok: approve ? "Approved." : "Not approved. The applicant can see your reason." };
}

export async function officeRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isCounsellor) return { error: "Only counsellors and admissions heads record requests." };
  const app = id(f, "application"), kind = str(f, "kind"), reason = str(f, "reason").slice(0, 1000), pay = id(f, "payment");
  if (!app) return { error: "Application not found." };
  if (!["withdraw", "refund"].includes(kind)) return { error: "Choose what is asked for." };
  if (reason.length < 3) return { error: "Say why." };
  if (kind === "refund" && !pay) return { error: "Choose the payment to refund." };
  const { error } = await loose(ctx.db).rpc("office_request", { p_org: ctx.org.id, p_app: app, p_kind: kind, p_reason: reason, p_payment: kind === "refund" ? pay : null });
  if (error) return { error: friendly(error.message) };
  refresh(app);
  return { ok: "Request recorded. An admissions head decides it." };
}

export async function recordHandover(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const app = id(f, "application"), action = str(f, "action");
  if (!app) return { error: "Application not found." };
  if (!["received", "returned"].includes(action)) return { error: "Choose received or returned." };
  const items = [...f.getAll("items").map(String), str(f, "other")].map((s) => s.trim().slice(0, 120)).filter((s) => s.length >= 2);
  if (!items.length) return { error: "Choose at least one document." };
  const { data, error } = await loose(ctx.db).rpc("record_handover", { p_org: ctx.org.id, p_app: app, p_items: items, p_action: action, p_note: str(f, "note").slice(0, 300) || null });
  if (error) return { error: friendly(error.message) };
  refresh(app);
  return { ok: `${Number(data ?? items.length)} ${action === "received" ? "received" : "returned"}.` };
}

export async function saveOfferSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes offer settings." };
  const od = Number(str(f, "offer_days")), ad = Number(str(f, "admit_days"));
  if (!Number.isInteger(od) || od < 1 || od > 60) return { error: "Days to accept must be from 1 to 60." };
  if (!Number.isInteger(ad) || ad < 1 || ad > 120) return { error: "Days to complete admission must be from 1 to 120." };
  const p = {
    offer_days: od, admit_days: ad, auto_waitlist: f.get("auto_waitlist") === "on", offer_needs_approval: f.get("offer_needs_approval") === "on",
    letter_signatory: str(f, "letter_signatory").slice(0, 120), letter_terms: str(f, "letter_terms").slice(0, 3000),
  };
  const { error } = await loose(ctx.db).rpc("set_offer_settings", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/offers");
  return { ok: "Saved." };
}

export async function saveProgrammeAdmit(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "Only an admissions head changes programmes." };
  const prog = id(f, "programme"), cls = id(f, "class_id"), fee = money(str(f, "accept_fee"));
  if (!prog) return { error: "Programme not found." };
  if (Number.isNaN(fee)) return { error: "Enter the fee in whole rupees." };
  const { error } = await loose(ctx.db).rpc("set_programme_admit", { p_org: ctx.org.id, p_programme: prog, p_class: cls || null, p_accept_fee: fee });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/setup/programmes");
  return { ok: "Saved." };
}
