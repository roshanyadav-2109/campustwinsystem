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
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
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
  if (ctx.readOnly) return { error: "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings." };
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

// ---- 0983: renewal rules, renewals, checks, government portal windows
const pctOk = (v: string) => !v || (/^\d{1,3}(\.\d{1,2})?$/.test(v) && Number(v) > 0 && Number(v) <= 100);
const cgpaOk = (v: string) => !v || (/^\d{1,2}(\.\d{1,2})?$/.test(v) && Number(v) > 0 && Number(v) <= 10);
const intOk = (v: string) => !v || /^\d{1,2}$/.test(v);

export async function saveRules(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id")), a = str(f, "min_attendance"), b = str(f, "max_backlogs"), g = str(f, "min_cgpa");
  if (!id) return { error: "Choose a scheme." };
  if (!pctOk(a)) return { error: "Attendance is a percent, for example 75." };
  if (!intOk(b)) return { error: "Backlogs is a whole number, 0 for none." };
  if (!cgpaOk(g)) return { error: "CGPA is between 0 and 10, for example 7." };
  return run("approve", "scholarship_scheme_rules", { p_id: id, p: { min_attendance: a || null, max_backlogs: b || null, min_cgpa: g || null, renewal: str(f, "renewal") || "none" } }, "Saved.", true);
}

// Last period's approved awards become renewal applications: into a copy of the scheme for a new year, or into a scheme chosen.
export async function startRenewals(_: ActionResult, f: FormData): Promise<ActionResult> {
  const from = idOf(str(f, "from")), to = idOf(str(f, "to")), fy = str(f, "fy");
  if (!from) return { error: "Choose the scheme to renew." };
  if (!to && !/^\d{4}-\d{2}$/.test(fy)) return { error: "Write the new year like 2027-28, or choose a scheme to renew into." };
  return run("setup", "scholarship_renew", { p_from: from, p_fy: to ? null : fy, p_to: to }, (d) => {
    const r = (d ?? {}) as { added?: number; skipped?: number };
    return `${r.added ?? 0} renewal${r.added === 1 ? "" : "s"} added${r.skipped ? `, ${r.skipped} skipped (already there or left)` : ""}. Review them below.`;
  });
}

export async function checkAgain(_: ActionResult, f: FormData): Promise<ActionResult> {
  const app = idOf(str(f, "application_id")), scheme = idOf(str(f, "scheme_id"));
  if (!app && !scheme) return { error: "Choose a scheme." };
  const ctx = await scholarCtx("all");
  if (!ctx.caps.setup && !ctx.caps.approve) return { error: "You cannot check scholarship applications." };
  const { data, error } = await loose(ctx.db).rpc("scholarship_check", { p_org: ctx.org.id, p_app: app, p_scheme: app ? null : scheme });
  if (error) return { error: friendly(error.message) };
  return done(`Checked ${Number(data ?? 0)} again with today's attendance and results.`);
}

export async function savePortal(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = idOf(str(f, "id")), opens = str(f, "opens_on"), by = str(f, "apply_by"), ver = str(f, "verify_by");
  const a = str(f, "min_attendance"), b = str(f, "max_backlogs"), g = str(f, "min_cgpa"), link = str(f, "link");
  if (!day(by)) return { error: "Enter the last date to apply." };
  if ((opens && !day(opens)) || (ver && !day(ver))) return { error: "Check the dates." };
  if (!pctOk(a) || !intOk(b) || !cgpaOk(g)) return { error: "Check the renewal rules (attendance percent, backlogs, CGPA)." };
  if (link && !/^https:\/\//.test(link)) return { error: "The portal link starts with https://" };
  return run("setup", "scholarship_portal_save", { p: {
    id, portal: str(f, "portal"), scheme_name: str(f, "scheme_name"), fy: str(f, "fy") || null, opens_on: opens || null, apply_by: by, verify_by: ver || null,
    categories: f.getAll("categories").map(String), min_attendance: a || null, max_backlogs: b || null, min_cgpa: g || null, link: link || null, note: str(f, "note"),
    active: id ? f.get("active") === "on" : undefined,
  } }, "Saved.");
}
