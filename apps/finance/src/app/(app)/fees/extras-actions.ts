"use server";
import { revalidatePath } from "next/cache";
import { feeCtx, parseCsv, isDay, campusCatalog, type FeeCaps } from "@/lib/fees";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import type { ActionResult } from "@/components/action-form";

// 0863 (fee merge P2b): transport / hostel / mess heads and missed charges, fee letters, opening dues, refund policy, sponsor shares,
// nightly fines. The database checks the fee role, the edition and the books again; these checks only give clearer messages.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (s: string) => (/^\d{1,15}$/.test(s) ? Number(s) : null);
const num = (s: string) => {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) && Math.abs(Math.round(n * 100) - n * 100) < 1e-6 ? Math.round(n * 100) / 100 : NaN;
};
const done = (ok: string, go?: string): ActionResult => { revalidatePath("/", "layout"); return { ok, go }; };
const rs = "Your plan has ended, so nothing can be changed. The owner or finance head chooses a plan under Settings.";

async function call(need: keyof FeeCaps, fn: string, args: Record<string, unknown>) {
  const ctx = await feeCtx(need);
  if (ctx.readOnly) return { error: rs as string, data: null as unknown, ctx };
  const { data, error } = await loose(ctx.db).rpc(fn, { p_org: ctx.org.id, ...args });
  return { error: error ? friendly(error.message) : null, data: data as unknown, ctx };
}

// ------------------------------------------------------------ nightly fines
export async function setNightlyFines(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: rs };
  const on = f.get("on") === "on";
  const { error } = await loose(ctx.db).from("fee_settings").update({ fines_nightly: on, updated_at: new Date().toISOString() }).eq("org_id", ctx.org.id);
  if (error) return { error: friendly(error.message) };
  return done(on ? "Fines are charged every night." : "Fines are charged only when you run them.");
}

// ------------------------------------------------------------ transport, hostel and mess from Operations
export async function setOpsHead(_: ActionResult, f: FormData): Promise<ActionResult> {
  const kind = str(f, "kind");
  if (!["transport", "hostel", "mess"].includes(kind)) return { error: "Choose transport, hostel or mess." };
  const r = await call("setup", "fee_ops_head_set", { p_kind: kind, p_head: idOf(str(f, "head_id")) });
  return r.error ? { error: r.error } : done("Saved.");
}

// 0866 / 0867: the Finance head each kind of CampusTwin charge is billed under (exam, transcript, course ... fees raised from CampusTwin)
const CT_KEYS = ["exam", "supplementary", "revaluation", "retotalling", "photocopy", "transcript", "course", "re_registration", "semester_late",
  "condonation", "transfer", "opening", "other"];
export async function setCtHead(_: ActionResult, f: FormData): Promise<ActionResult> {
  const key = str(f, "key");
  if (!CT_KEYS.includes(key)) return { error: "Choose a kind of charge." };
  const r = await call("setup", "fee_ct_head_set", { p_key: key, p_head: idOf(str(f, "head_id")) });
  return r.error ? { error: r.error } : done("Saved.");
}

export async function billExtras(_: ActionResult, f: FormData): Promise<ActionResult> {
  const r = await call("setup", "fee_bill_extras", { p_payer: idOf(str(f, "payer_id")) });
  if (r.error) return { error: r.error };
  const d = (r.data ?? {}) as { billed?: number; total?: number };
  return done(d.billed ? `${d.billed} missed charge${d.billed === 1 ? "" : "s"} billed.` : "Nothing was missed.");
}

// ------------------------------------------------------------ fee letters
export async function addLetter(_: ActionResult, f: FormData): Promise<ActionResult> {
  const purpose = str(f, "purpose"), adm = str(f, "admission_no");
  let payer = idOf(str(f, "payer_id"));
  if (!["education_loan", "visa", "scholarship", "employer", "other"].includes(purpose)) return { error: "Choose what the letter is for." };
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: rs };
  if (!payer) {
    if (!adm) return { error: "Enter the admission number." };
    const { data } = await loose(ctx.db).from("payer").select("id").eq("org_id", ctx.org.id).eq("admission_no", adm).limit(2);
    const rows = (data ?? []) as { id: number }[];
    if (rows.length !== 1) return { error: rows.length ? "That admission number is at two campuses; open the student and ask from there." : "No student has that admission number." };
    payer = rows[0].id;
  }
  const { error } = await loose(ctx.db).rpc("fee_letter_add", { p_org: ctx.org.id, p_payer: payer, p_purpose: purpose, p_addressed_to: str(f, "addressed_to") || null, p_note: str(f, "note") || null });
  if (error) return { error: friendly(error.message) };
  return done("Request added. Check it and issue the letter.", "/fees/letters");
}

export async function issueLetter(_: ActionResult, f: FormData): Promise<ActionResult> {
  const r = await call("setup", "fee_letter_issue", { p_id: idOf(str(f, "id")), p_office_note: str(f, "office_note") || null });
  return r.error ? { error: r.error } : done(`Letter ${String(r.data)} issued.`);
}

export async function declineLetter(_: ActionResult, f: FormData): Promise<ActionResult> {
  if (str(f, "office_note").length < 3) return { error: "Say why, so the family knows what to do." };
  const r = await call("setup", "fee_letter_decline", { p_id: idOf(str(f, "id")), p_office_note: str(f, "office_note") });
  return r.error ? { error: r.error } : done("Declined.");
}

// ------------------------------------------------------------ opening dues (CSV)
// Columns by header name: admission_no, amount, due_date (optional), label (optional), campus (optional: name or id, needed when an
// admission number is used at two campuses).
export async function importOpening(_: ActionResult, f: FormData): Promise<ActionResult> {
  const rows = parseCsv(str(f, "csv"));
  if (rows.length < 2) return { error: "Paste a header row and at least one student." };
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z]+/g, "_"));
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const iAdm = col("admission_no", "admission_number", "admission", "adm_no"), iAmt = col("amount", "dues", "due", "opening", "balance");
  if (iAdm < 0 || iAmt < 0) return { error: "The first row must have admission_no and amount columns." };
  const iDue = col("due_date", "due_on", "date"), iLabel = col("label", "description", "details"), iCampus = col("campus", "school", "campus_id");
  if (rows.length - 1 > 5000) return { error: "Import at most 5,000 students at a time." };
  const ctx = await feeCtx("setup");
  if (ctx.readOnly) return { error: rs };
  const campuses = iCampus >= 0 ? await campusCatalog(ctx.org.id) : [];
  const out: Record<string, unknown>[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const amount = num((r[iAmt] ?? "").trim()), due = iDue >= 0 ? (r[iDue] ?? "").trim() : "";
    if (!(amount > 0)) return { error: `Row ${i + 1}: the amount must be a number above zero.` };
    if (due && !isDay(due)) return { error: `Row ${i + 1}: write the due date as YYYY-MM-DD.` };
    let campus: number | null = null;
    const cv = iCampus >= 0 ? (r[iCampus] ?? "").trim() : "";
    if (cv) {
      const c = campuses.find((x) => String(x.id) === cv || x.name.toLowerCase() === cv.toLowerCase());
      if (!c) return { error: `Row ${i + 1}: no campus called ${cv}.` };
      campus = c.id;
    }
    out.push({ admission_no: (r[iAdm] ?? "").trim(), amount, due_date: due || null, label: iLabel >= 0 ? (r[iLabel] ?? "").trim() || null : null, campus });
  }
  const l = loose(ctx.db);
  const { data, error } = await l.rpc("fee_import_opening", { p_org: ctx.org.id, p_rows: out, p_account: ctx.books ? idOf(str(f, "account_id")) : null });
  if (error) return { error: friendly(error.message) };
  const d = (data ?? {}) as { batch?: number; added?: number; skipped?: number; not_found?: { row: number; admission_no: string; why: string }[]; waiting?: number };
  // with the books on, the run reaches the ledger a few hundred payers at a time
  let waiting = Number(d.waiting ?? 0);
  for (let k = 0; waiting > 0 && d.batch && k < 40; k++) {
    const p = await l.rpc("fee_post_pending", { p_org: ctx.org.id, p_batch: d.batch, p_chunks: 5 });
    if (p.error) return { error: `Added ${d.added ?? 0}; posting stopped: ${friendly(p.error.message)}. Post the rest under Fee billing.` };
    waiting = Number(p.data ?? 0);
  }
  const miss = d.not_found ?? [];
  const missText = miss.length ? ` Not added: ${miss.slice(0, 8).map((m) => `row ${Number(m.row) + 1} ${m.admission_no} (${m.why})`).join(", ")}${miss.length > 8 ? ` and ${miss.length - 8} more` : ""}.` : "";
  return done(`${d.added ?? 0} students got opening dues${d.skipped ? `, ${d.skipped} already had them` : ""}.${waiting > 0 ? " Some still wait to be posted: post them under Fee billing." : ""}${missText}`);
}

// ------------------------------------------------------------ refund policy (colleges and universities)
export async function setRefundPolicy(_: ActionResult, f: FormData): Promise<ActionResult> {
  const [campusPart, fy] = str(f, "year_key").split("|"), last = str(f, "last_date");
  if (!/^\d{4}-\d{2}$/.test(fy ?? "")) return { error: "Choose the year." };
  if (!isDay(last)) return { error: "Enter the last date of admission." };
  const slabs: { upto: number; pct: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const u = str(f, `upto_${i}`), p = str(f, `pct_${i}`);
    if (!u && !p) continue;
    if (!/^-?\d{1,4}$/.test(u) || !(num(p) >= 0 && num(p) <= 100)) return { error: `Slab ${slabs.length + 1} needs the days (a whole number, negative before the last date) and a percent from 0 to 100.` };
    slabs.push({ upto: Number(u), pct: num(p) });
  }
  const pp = str(f, "processing_pct"), pc = str(f, "processing_cap");
  const r = await call("approve", "fee_refund_policy_set", {
    p_school: idOf(campusPart ?? ""), p_fy: fy, p_last_date: last, p_slabs: slabs.length ? slabs.sort((a, b) => a.upto - b.upto) : null,
    p_processing_pct: pp ? num(pp) : null, p_processing_cap: pc ? num(pc) : null,
  });
  return r.error ? { error: r.error } : done("Refund policy saved.");
}

// ------------------------------------------------------------ sponsor shares (scholarships, D7)
export async function addSponsorShare(_: ActionResult, f: FormData): Promise<ActionResult> {
  const amount = num(str(f, "amount"));
  if (!(amount > 0)) return { error: "Enter the amount the sponsor pays." };
  const r = await call("setup", "scholarship_sponsor_share_quick", {
    p_payer: idOf(str(f, "payer_id")), p_demand: idOf(str(f, "demand_id")), p_sponsor: idOf(str(f, "sponsor_id")), p_amount: amount,
    p_claim_ref: str(f, "claim_ref") || null, p_note: str(f, "note") || null,
  });
  return r.error ? { error: r.error } : done("Sponsor share recorded. The student's own part of the bill is now less by it.");
}

export async function sponsorStep(_: ActionResult, f: FormData): Promise<ActionResult> {
  const step = str(f, "status");
  if (!["claimed", "received", "rejected"].includes(step)) return { error: "Choose the step." };
  if (step === "rejected" && str(f, "note").length < 3) return { error: "Say why the claim was rejected." };
  const date = str(f, "date");
  if (step === "received" && date && !isDay(date)) return { error: "Enter the date the money came." };
  const r = await call("setup", "scholarship_sponsor_status", {
    p_id: idOf(str(f, "id")), p_status: step, p_claim_ref: str(f, "claim_ref") || null, p_note: str(f, "note") || null,
    p_mode: step === "received" ? str(f, "mode") || "neft" : null, p_reference: str(f, "reference") || null, p_date: date || null,
  });
  if (r.error) return { error: r.error };
  return done(step === "received" ? "Received: a fee receipt from the sponsor was recorded." : step === "claimed" ? "Marked as claimed." : "Rejected: the student owes this part again.");
}
