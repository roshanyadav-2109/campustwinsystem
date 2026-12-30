"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { gate, type Perm } from "@/lib/support";

// Institution accounts and product links (LINK-A, 0560-0563). Eternity team (console owners) only; support officers
// never. Every change goes through a core function that records it in core.audit_event with the owner's email.
export type LinkResult = { ok: boolean; message: string } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plain = (m: string) => m.replace(/^.*?ERROR:\s*/i, "").slice(0, 240);

// Which permission each function needs (1001): account structure and links = Owner / Admin; adding a product = Billing too.
const PERM: Record<string, Perm> = {
  account_merge: "inst.manage", account_move_org: "inst.manage", account_detach_org: "inst.manage", account_rename: "inst.manage",
  account_set_admins: "inst.manage", school_mark_test: "inst.manage", set_finance_layout: "inst.manage",
  account_add_product: "billing.manage", link_event_retry: "links.manage", link_event_discard: "links.manage",
};
async function core(fn: string, target?: string | null) {
  const u = await gate(PERM[fn] ?? "inst.manage", fn.startsWith("link_") ? "links" : "accounts", fn.replace(/_/g, " "), target);
  if (!u) throw new Error("Not authorized");
  return { db: (createAdminClient() as any).schema("core"), owner: u.email };
}

async function call(fn: string, args: Record<string, unknown>, done: string, paths: string[]): Promise<LinkResult> {
  const target = Object.values(args).filter((v) => typeof v === "string" || typeof v === "number").slice(0, 2).join(" ");
  const { db, owner } = await core(fn, target);
  const { error } = await db.rpc(fn, { ...args, p_actor_email: owner });
  if (error) return { ok: false, message: plain(error.message) };
  paths.forEach((p) => revalidatePath(p));
  return { ok: true, message: done };
}

export async function mergeAccounts(_: LinkResult, f: FormData): Promise<LinkResult> {
  const keep = String(f.get("keep") ?? ""), drop = String(f.get("drop") ?? "");
  if (!UUID.test(keep) || !UUID.test(drop)) return { ok: false, message: "Choose both accounts." };
  if (keep === drop) return { ok: false, message: "Choose two different accounts." };
  return call("account_merge", { p_keep: keep, p_drop: drop }, "Accounts merged.", ["/console/accounts"]);
}

export async function moveOrg(_: LinkResult, f: FormData): Promise<LinkResult> {
  const org = String(f.get("org") ?? ""), account = String(f.get("account") ?? "");
  if (!UUID.test(org) || !UUID.test(account)) return { ok: false, message: "Choose the organisation and the account." };
  return call("account_move_org", { p_org: org, p_account: account }, "Organisation moved.", ["/console/accounts"]);
}

export async function detachOrg(_: LinkResult, f: FormData): Promise<LinkResult> {
  const org = String(f.get("org") ?? "");
  if (!UUID.test(org)) return { ok: false, message: "Choose the organisation." };
  return call("account_detach_org", { p_org: org }, "Organisation split into its own account.", ["/console/accounts"]);
}

export async function addProduct(_: LinkResult, f: FormData): Promise<LinkResult> {
  const account = String(f.get("account") ?? ""), product = String(f.get("product") ?? ""), owner = String(f.get("owner") ?? "").trim().toLowerCase();
  if (!UUID.test(account)) return { ok: false, message: "Choose the account." };
  if (!["hr", "finance", "desk", "alumni", "placement", "admissions"].includes(product)) return { ok: false, message: "Choose a product." };
  if (!owner.includes("@")) return { ok: false, message: "Enter the owner's email (a login already in this account)." };
  return call("account_add_product", { p_account: account, p_product: product, p_owner_email: owner }, "Product added. Its owner can open it now.", ["/console/accounts"]);
}

export async function retryEvent(_: LinkResult, f: FormData): Promise<LinkResult> {
  const id = Number(f.get("id"));
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Unknown event." };
  return call("link_event_retry", { p_event: id }, "Queued again.", ["/console/links"]);
}

export async function discardEvent(_: LinkResult, f: FormData): Promise<LinkResult> {
  const id = Number(f.get("id"));
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Unknown event." };
  return call("link_event_discard", { p_event: id }, "Discarded.", ["/console/links"]);
}

// Settings that had no screen (0875): rename an account, mark an institution as test data, one Finance per university campus.
export async function renameAccount(_: LinkResult, f: FormData): Promise<LinkResult> {
  const account = String(f.get("account") ?? ""), name = String(f.get("name") ?? "").trim();
  if (!UUID.test(account)) return { ok: false, message: "Unknown account." };
  if (name.length < 1 || name.length > 200) return { ok: false, message: "Give the account a name (up to 200 characters)." };
  return call("account_rename", { p_account: account, p_name: name }, "Account renamed.", ["/console/accounts"]);
}

// The account's main admin and co-admins (0883, 0992): set by email (co-admins one per line or comma-separated); logged with the owner's email.
export async function setAccountAdmins(_: LinkResult, f: FormData): Promise<LinkResult> {
  const account = String(f.get("account") ?? ""), main = String(f.get("main") ?? "").trim();
  const co = String(f.get("co") ?? "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  if (!UUID.test(account)) return { ok: false, message: "Unknown account." };
  if (!main) return { ok: false, message: "Enter the main admin's email." };
  return call("account_set_admins", { p_account: account, p_main_email: main, p_co_emails: co }, "Admins saved.", ["/console/accounts"]);
}

export async function markTestData(_: LinkResult, f: FormData): Promise<LinkResult> {
  const id = Number(f.get("id")), test = String(f.get("test") ?? "") === "yes";
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Unknown institution." };
  return call("school_mark_test", { p_school: id, p_test: test }, test ? "Marked as test data." : "No longer test data.", [`/console/school/${id}/settings`]);
}

export async function setFinanceLayout(_: LinkResult, f: FormData): Promise<LinkResult> {
  const id = Number(f.get("id")), perCampus = String(f.get("layout") ?? "") === "per_campus";
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Unknown university." };
  const { db } = await core("set_finance_layout", `university ${id}`);
  const { error } = await db.rpc("set_finance_layout", { p_university: id, p_per_campus: perCampus });
  if (error) return { ok: false, message: plain(error.message) };
  revalidatePath(`/console/university/${id}/settings`);
  return { ok: true, message: perCampus ? "Each campus now keeps its own Finance books." : "The whole university keeps one set of Finance books." };
}

// ---- AI features of one account (1165): off until switched on here; the institution recharges first and each use comes off its balance.
const AI = new Set(["ai_calling", "call_summary", "call_first", "ready_reply", "lesson_plan", "remarks", "complaints", "bills", "voice_call"]);
async function aiOrg(account: string): Promise<string | null> {
  if (!UUID.test(account)) return null;
  const { data } = await (createAdminClient() as any).schema("core").from("organisation").select("id").eq("account_id", account).order("created_at").limit(1).maybeSingle();
  return data?.id ?? null;
}
export async function setAiFeature(_: LinkResult, f: FormData): Promise<LinkResult> {
  const account = String(f.get("account") ?? ""), feature = String(f.get("feature") ?? ""), on = f.get("on") === "1";
  const u = await gate("inst.manage", "accounts", `ai ${feature} ${on ? "on" : "off"}`, account);
  if (!u) return { ok: false, message: "Not allowed." };
  const org = await aiOrg(account);
  if (!org || !AI.has(feature)) return { ok: false, message: "Unknown account." };
  const { error } = await (createAdminClient() as any).schema("core").rpc("ai_set_feature", { p_org: org, p_feature: feature, p_on: on, p_by: u.email });
  if (error) return { ok: false, message: plain(error.message) };
  revalidatePath("/console/accounts/overview");
  return { ok: true, message: on ? "Switched on." : "Switched off." };
}
export async function rechargeAi(_: LinkResult, f: FormData): Promise<LinkResult> {
  const account = String(f.get("account") ?? ""), rupees = Number(f.get("rupees")), ref = String(f.get("ref") ?? "").trim().slice(0, 80), gst = f.get("gst") === "1" ? Number(f.get("gst_pct")) : 0;
  const u = await gate("money.manage", "accounts", "ai recharge", account, { rupees, ref, gst });
  if (!u) return { ok: false, message: "Not allowed." };
  if (!Number.isFinite(rupees) || rupees <= 0 || rupees > 1_000_000) return { ok: false, message: "Enter an amount up to ₹10,00,000." };
  if (!Number.isFinite(gst) || gst < 0 || gst > 50 || (f.get("gst") === "1" && gst === 0)) return { ok: false, message: "Enter a GST rate above 0 and up to 50." };
  if (!ref) return { ok: false, message: "Enter the payment reference." };
  const org = await aiOrg(account);
  if (!org) return { ok: false, message: "Unknown account." };
  const { error } = await (createAdminClient() as any).schema("core").rpc("ai_recharge", { p_org: org, p_paise: Math.round(rupees * 100), p_ref: ref, p_by: u.email, p_gst_pct: gst });
  if (error) return { ok: false, message: plain(error.message) };
  revalidatePath("/console/accounts/overview");
  return { ok: true, message: "Recharge added." };
}
/** GST on wallet recharges for every institution: added or not, and at what rate (1172). */
export async function setWalletGst(_: LinkResult, f: FormData): Promise<LinkResult> {
  const on = f.get("gst") === "1", pct = Number(f.get("gst_pct"));
  const u = await gate("money.manage", "billing", "wallet gst", null, { on, pct });
  if (!u) return { ok: false, message: "Not allowed." };
  const { error } = await (createAdminClient() as any).schema("core").rpc("gst_set", { p_kind: "wallet", p_on: on, p_pct: pct, p_by: u.email });
  if (error) return { ok: false, message: plain(error.message) };
  revalidatePath("/console/billing/settings"); revalidatePath("/console/accounts/overview");
  return { ok: true, message: on ? `GST of ${pct}% is added to new recharges.` : "New recharges have no GST." };
}
