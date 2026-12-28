"use server";
import { revalidatePath } from "next/cache";
import { gate, getConsoleUser, logActivity, type Perm } from "@/lib/support";
import * as B from "@/lib/billing";
import { quoteUrl } from "@/lib/quote-link";
import { refreshBrand } from "@/lib/brand-server";
import { wwwAddressesLater } from "@/lib/console/www-addresses";
import { createAdminClient } from "@/lib/supabase/admin";

// Quote sending and billing (migration 1003). The page checks the permission, the database checks it again and logs the change.
export type R = { ok: boolean; error?: string; message?: string };
const no: R = { ok: false, error: "Not allowed." };
const done = (r: { error?: string }, message?: string, paths: string[] = []): R => {
  if (r.error) return { ok: false, error: r.error };
  revalidatePath("/console/billing", "layout");
  paths.forEach((p) => revalidatePath(p));
  return { ok: true, message };
};
async function who(perm: Perm | Perm[], action: string, target?: string) { return gate(perm, "billing", action, target ?? null); }

// ---- Sales: send the quote (makes the secure link), stop the link, record a paper acceptance
export async function sendQuote(id: number, emails: string): Promise<R & { url?: string }> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "send quote", `quote ${id}`);
  const list = emails.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  const r = await B.quoteSend(u.email, id, list);
  if (r.error || !r.token) return { ok: false, error: r.error ?? "Could not send." };
  revalidatePath(`/console/sales/quotes/${id}`); revalidatePath("/console/sales", "layout");
  return { ok: true, url: quoteUrl(r.token) };
}
export async function stopQuoteLink(id: number): Promise<R> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "stop quote link", `quote ${id}`);
  return done(await B.quoteLinkRevoke(u.email, id), "The link no longer opens.", [`/console/sales/quotes/${id}`]);
}
export async function recordAcceptance(id: number, name: string, designation: string, note: string): Promise<R> {
  const u = await getConsoleUser(); if (!u) return no;
  await logActivity(u, "sales", "record quote acceptance", `quote ${id}`);
  const { quoteStatus } = await import("@/lib/sales");
  const clean = (s: string) => s.replace(/\|/g, " ").trim();
  const r = await quoteStatus(u.email, id, "accepted", `${clean(name)}|${clean(designation)}|${clean(note)}`);
  return done(r, "Recorded. The invoice is made.", [`/console/sales/quotes/${id}`]);
}
export async function setGoliveRule(quote: number, on: string[]): Promise<R> {
  const u = await who("money.manage", "set go-live rule", `quote ${quote}`); if (!u) return no;
  return done(await B.goliveRule(u.email, quote, on), "Saved.", [`/console/sales/quotes/${quote}`]);
}

// ---- settings
export async function saveCompany(_p: R | null, f: FormData): Promise<R> {
  const u = await who("money.manage", "change company billing details"); if (!u) return no;
  const keys = ["legal_name", "trade_name", "address", "state_code", "gstin", "pan", "email", "phone", "sac", "bank_name", "bank_account_name", "bank_account_no", "bank_ifsc", "bank_branch", "payment_days", "restrict_after_days"];
  const company = Object.fromEntries(keys.map((k) => [k, String(f.get(k) ?? "").trim()]));
  const r = await B.settingsSet(u.email, company, String(f.get("terms") ?? ""));
  return done(r, r.ready ? "Saved. New invoices are tax invoices." : "Saved. Invoices stay proforma until the GSTIN and state are set.");
}

// ---- customers
export async function saveCustomerDetails(id: number, _p: R | null, f: FormData): Promise<R> {
  const u = await who("money.manage", "change customer billing details", `customer ${id}`); if (!u) return no;
  const input = Object.fromEntries(["legal_name", "gstin", "address", "state_code", "billing_email"].map((k) => [k, String(f.get(k) ?? "").trim()]));
  return done(await B.customerDetails(u.email, id, input), "Saved.");
}
export async function setAllowedDate(id: number, date: string): Promise<R> {
  const u = await who(["golive", "money.manage"], "set latest allowed cheque date", `customer ${id}`); if (!u) return no;
  return done(await B.allowedDate(u.email, id, date), "Saved.");
}
export async function goLive(id: number, input: { web_address: string; plan: string; admin_email: string; admin_name: string; campuses: { name: string; web_address: string }[]; override: string }): Promise<R> {
  const u = await who("golive", "start account", `customer ${id}`); if (!u) return no;
  const r = await B.golive(u.email, id, input);
  if (!r.error) { refreshBrand(); wwwAddressesLater(); revalidatePath("/console"); }
  return done(r, r.error ? undefined : `Live at ${r.web_address}. ${r.main_admin} can now sign in with Google.`);
}
/** Go-live form: is this web address free (the same test the go-live makes: no school, university or reserved name)? */
export async function webAddressFree(slug: string): Promise<{ free: boolean; error?: string }> {
  const u = await getConsoleUser(); if (!u) return { free: false, error: "Not allowed." };
  const v = String(slug ?? "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,40}[a-z0-9]$/.test(v)) return { free: false, error: "Use 3 to 42 lowercase letters, digits and hyphens." };
  const admin = createAdminClient();
  const [a, b, c] = await Promise.all([
    admin.from("school").select("id").eq("slug", v).limit(1),
    admin.from("university").select("id").eq("slug", v).limit(1),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (admin as any).schema("core").from("reserved_name").select("name").eq("name", v).limit(1),
  ]);
  const used = [a, b, c].some((x: { data: unknown[] | null }) => (x.data ?? []).length > 0);
  return { free: !used };
}
export async function restrictAccount(id: number, on: boolean, reason: string): Promise<R> {
  const u = await who("money.manage", on ? "restrict account" : "lift restriction", `customer ${id}`); if (!u) return no;
  return done(await B.restrict(u.email, id, on, reason), on ? "Read-only now: nobody at the institution can save changes." : "Restriction lifted: the institution can work normally again.");
}
export async function markReminded(customer: number, ref: string, note: string): Promise<R> {
  const u = await who(["money.manage", "golive"], "mark reminded", `customer ${customer}`); if (!u) return no;
  return done(await B.reminderDone(u.email, customer, ref, note), "Noted.");
}

// ---- invoices and payments
export async function finaliseInvoice(id: number): Promise<R> {
  const u = await who("money.manage", "issue tax invoice", `invoice ${id}`); if (!u) return no;
  const r = await B.invoiceFinalise(u.email, id);
  return done(r, r.number ? `Tax invoice ${r.number} issued.` : undefined);
}
export async function addPayment(invoice: number, input: Record<string, string>): Promise<R> {
  const u = await who("money.manage", `record ${input.method}`, `invoice ${invoice}`); if (!u) return no;
  return done(await B.paymentAdd(u.email, invoice, input), "Recorded.");
}
export async function paymentStep(id: number, step: string, input: Record<string, string>): Promise<R> {
  const u = await who("money.manage", `payment ${step}`, `payment ${id}`); if (!u) return no;
  const r = await B.paymentStep(u.email, id, step, input);
  return done(r, r.receipt_no ? `Cleared. Receipt ${r.receipt_no}.` : "Saved.");
}
export async function addPO(invoice: number, input: Record<string, string>): Promise<R> {
  const u = await who("money.manage", "record purchase order", `invoice ${invoice}`); if (!u) return no;
  return done(await B.poAdd(u.email, invoice, input), "Recorded.");
}
export async function decidePO(id: number, accept: boolean, note: string): Promise<R> {
  const u = await who("money.manage", accept ? "accept purchase order" : "reject purchase order", `po ${id}`); if (!u) return no;
  return done(await B.poDecide(u.email, id, accept, note), accept ? "Accepted." : "Rejected.");
}

// ---- contract schedule, renewals, student growth (1021)
export async function saveContract(id: number, input: Record<string, string>): Promise<R> {
  const u = await who("money.manage", "change contract terms", `customer ${id}`); if (!u) return no;
  return done(await B.contractSet(u.email, id, input), "Saved.");
}
export async function countStudents(id: number): Promise<R> {
  const u = await who("money.manage", "count students", `customer ${id}`); if (!u) return no;
  const r = await B.countNow(u.email, id);
  return done(r, r.error ? undefined : `${(r.total ?? 0).toLocaleString("en-IN")} active students counted.${r.trueup ? " A true-up is drafted: tell the customer before invoicing it." : r.note ? ` ${r.note}` : ""}`);
}
export async function issuePeriod(id: number, year: number, period: number): Promise<R> {
  const u = await who("money.manage", "issue scheduled invoice", `customer ${id} year ${year} period ${period}`); if (!u) return no;
  const r = await B.periodIssue(u.email, id, year, period);
  return done(r, r.number ? `Invoice ${r.number} issued.` : undefined);
}
export async function trueupTold(id: number, note: string): Promise<R> {
  const u = await who("money.manage", "told customer of true-up", `true-up ${id}`); if (!u) return no;
  return done(await B.trueupTold(u.email, id, note), "Recorded. The invoice can follow after the notice days.");
}
export async function trueupIssue(id: number): Promise<R> {
  const u = await who("money.manage", "issue true-up invoice", `true-up ${id}`); if (!u) return no;
  const r = await B.trueupIssue(u.email, id);
  return done(r, r.number ? `Invoice ${r.number} issued.` : undefined);
}
export async function trueupWaive(id: number, reason: string): Promise<R> {
  const u = await who("money.manage", "waive true-up", `true-up ${id}`); if (!u) return no;
  return done(await B.trueupWaive(u.email, id, reason), "Waived.");
}
