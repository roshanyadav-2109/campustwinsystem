"use server";
import { revalidatePath } from "next/cache";
import { scholarCtx } from "@/lib/scholarships";
import type { FeeCaps } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// Every action runs as the signed-in person; the database functions (0846) check the role, the seats, the fund and the award
// again. These checks only give clearer messages. No redirect() (hangs on Workers).
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (s: string) => (/^\d{1,15}$/.test(s) ? Number(s) : null);
const money = (s: string) => {
  const v = Number(s.replace(/,/g, ""));
  return Number.isFinite(v) && Math.abs(Math.round(v * 100) - v * 100) < 1e-6 ? Math.round(v * 100) / 100 : NaN;
};
const day = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
const done = (ok: string): ActionResult => { revalidatePath("/scholarships", "layout"); revalidatePath("/fees", "layout"); return { ok }; };

async function run(need: keyof FeeCaps, fn: string, args: Record<string, unknown>, ok: string | ((d: unknown) => string), headOnly = false): Promise<ActionResult> {
  const ctx = await scholarCtx(need);
  if (headOnly && !ctx.isHeadOrOwner) return { error: "Only the Finance Head can set up scholarships." };
  if (ctx.readOnly) return { error: "Your plan has ended; this is read only." };
  const { data, error } = await loose(ctx.db).rpc(fn, { p_org: ctx.org.id, ...args });
  if (error) return { error: friendly(error.message) };
  return done(typeof ok === "function" ? ok(data) : ok);
}

export async function saveSponsor(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id"));
  return run("setup", "scholarship_sponsor_save", { p: { id, name: str(f, "name"), kind: str(f, "kind") || "private", party_id: idOf(str(f, "party_id")), contact: str(f, "contact"), note: str(f, "note"), active: id ? f.get("active") === "on" : undefined } }, "Saved.");
}

export async function saveScheme(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ak = str(f, "amount_kind") || "amount";
  const amount = str(f, "amount"), seats = str(f, "seats"), fund = str(f, "fund_total"), opens = str(f, "opens_on"), closes = str(f, "closes_on");
  if (Number.isNaN(money(amount)) || !amount) return { error: ak === "percent" ? "Enter the percent of fee, for example 25." : "Enter the amount in rupees." };
  if (seats && !/^\d{1,6}$/.test(seats)) return { error: "Seats is a whole number." };
  if (fund && Number.isNaN(money(fund))) return { error: "The fund is an amount in rupees." };
  if ((opens && !day(opens)) || (closes && !day(closes))) return { error: "Check the dates." };
  return run("approve", "scholarship_scheme_save", { p: {
    id: idOf(str(f, "id")), name: str(f, "name"), kind: str(f, "kind"), sponsor_id: idOf(str(f, "sponsor_id")), fy: str(f, "fy") || null, amount_kind: ak, amount,
    seats: seats || null, fund_total: fund || null, eligibility: str(f, "eligibility"), docs_required: str(f, "docs").split(/\n|,/).map((x) => x.trim()).filter(Boolean).slice(0, 12),
    opens_on: opens || null, closes_on: closes || null,
  } }, "Saved.", true);
}

export async function setSchemeStatus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id"));
  if (!id) return { error: "Choose a scheme." };
  return run("approve", "scholarship_scheme_status", { p_id: id, p_status: str(f, "status") }, "Saved.", true);
}

// Staff enter an application for a student: found by admission number (or name) among the payers and, when the books are linked to
// CampusTwin, the campus students.
export async function enterApplication(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await scholarCtx("setup");
  const scheme = idOf(str(f, "scheme_id")), q = str(f, "who");
  if (!scheme || q.length < 2) return { error: "Choose the scholarship and type the student's admission number or name." };
  const l = loose(ctx.db);
  const found = await l.rpc("scholarship_find_people", { p_org: ctx.org.id, p_q: q });
  if (found.error) return { error: friendly(found.error.message) };
  const list = (found.data ?? []) as { payer_id?: number; campus_student_id?: number; name: string; admission_no: string }[];
  const exact = list.filter((x) => x.admission_no.toLowerCase() === q.toLowerCase());
  const pick = exact.length === 1 ? exact[0] : list.length === 1 ? list[0] : null;
  if (!pick) return { error: list.length ? "Several students match. Type the admission number." : "No student found with that admission number or name." };
  return run("setup", "scholarship_enter", { p_scheme: scheme, p_applicant: pick.payer_id ? { payer_id: pick.payer_id } : { campus_student_id: pick.campus_student_id }, p_statement: str(f, "statement") || null, p_docs_note: str(f, "docs_note") || null },
    `Entered for ${pick.name}.`);
}

export async function decideApplication(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id")), status = str(f, "status"), amount = str(f, "amount");
  if (!id) return { error: "Choose an application." };
  if (status === "approved" && (!amount || Number.isNaN(money(amount)))) return { error: "Enter the amount awarded in rupees." };
  return run("approve", "scholarship_decide", { p_id: id, p_status: status, p_reason: str(f, "reason") || null, p_amount: status === "approved" ? money(amount) : null, p_docs_ok: f.get("docs_ok") === "on" },
    status === "approved" ? "Approved." : status === "rejected" ? "Recorded." : "Shortlisted.");
}

export async function withdrawApplication(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id"));
  if (!id) return { error: "Choose an application." };
  return run("setup", "scholarship_withdraw", { p_id: id }, "Withdrawn.");
}

export async function disburse(_: ActionResult, f: FormData): Promise<ActionResult> {
  const app = idOf(str(f, "application_id")), mode = str(f, "mode"), amount = str(f, "amount"), paidOn = str(f, "paid_on");
  if (!app || !amount || Number.isNaN(money(amount))) return { error: "Enter the amount in rupees." };
  const bill = idOf(str(f, "bill_id"));
  if (mode === "fee_credit" && !bill) return { error: "Choose the fee bill to credit." };
  if (mode === "paid_out" && !day(paidOn)) return { error: "Enter the date it was paid." };
  return run("setup", "scholarship_disburse", {
    p_application: app, p_mode: mode, p_amount: money(amount), p_bill: mode === "fee_credit" ? bill : null, p_account: mode === "paid_out" ? idOf(str(f, "account_id")) : null,
    p_reference: str(f, "reference") || null, p_paid_on: mode === "paid_out" ? paidOn : null, p_note: str(f, "note") || null,
  }, (d) => {
    const r = d as { done?: boolean; approval_id?: number } | null;
    return r && r.done === false ? `Sent for approval (request ${r.approval_id}). Another person approves it under Approvals; then do this again to complete it.` : mode === "fee_credit" ? "Credited to the fee bill." : "Recorded.";
  });
}

export async function saveGovt(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await scholarCtx("setup");
  if (ctx.readOnly) return { error: "Your plan has ended; this is read only." };
  const id = idOf(str(f, "id")), sanctioned = str(f, "sanctioned"), credited = str(f, "credited_on");
  if (sanctioned && Number.isNaN(money(sanctioned))) return { error: "The amount sanctioned is in rupees." };
  if (credited && !day(credited)) return { error: "Check the date." };
  const p: Record<string, unknown> = {
    id, fy: str(f, "fy") || null, portal: str(f, "portal"), scheme_name: str(f, "scheme_name"), portal_app_id: str(f, "portal_app_id"), status: str(f, "status") || "applied",
    sanctioned: sanctioned || null, credited_on: credited || null, note: str(f, "note"),
  };
  if (!id) {
    const q = str(f, "who");
    if (q.length < 2) return { error: "Type the student's admission number or name." };
    const found = await loose(ctx.db).rpc("scholarship_find_people", { p_org: ctx.org.id, p_q: q });
    if (found.error) return { error: friendly(found.error.message) };
    const list = (found.data ?? []) as { payer_id?: number; campus_student_id?: number; admission_no: string }[];
    const exact = list.filter((x) => x.admission_no.toLowerCase() === q.toLowerCase());
    const pick = exact.length === 1 ? exact[0] : list.length === 1 ? list[0] : null;
    if (!pick) return { error: list.length ? "Several students match. Type the admission number." : "No student found with that admission number or name." };
    if (pick.payer_id) p.payer_id = pick.payer_id; else p.campus_student_id = pick.campus_student_id;
  }
  const { error } = await loose(ctx.db).rpc("scholarship_govt_save", { p_org: ctx.org.id, p });
  if (error) return { error: friendly(error.message) };
  return done("Saved.");
}
