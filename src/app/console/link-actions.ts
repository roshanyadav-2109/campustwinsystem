"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOwnerEmail } from "@/lib/owner";

// Institution accounts and product links (LINK-A, 0560-0563). Eternity team (console owners) only; support officers
// never. Every change goes through a core function that records it in core.audit_event with the owner's email.
export type LinkResult = { ok: boolean; message: string } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plain = (m: string) => m.replace(/^.*?ERROR:\s*/i, "").slice(0, 240);

async function core() {
  const owner = await getOwnerEmail();
  if (!owner) throw new Error("Not authorized");
  return { db: (createAdminClient() as any).schema("core"), owner };
}

async function call(fn: string, args: Record<string, unknown>, done: string, paths: string[]): Promise<LinkResult> {
  const { db, owner } = await core();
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
  if (!["hr", "finance", "desk", "alumni", "placement"].includes(product)) return { ok: false, message: "Choose a product." };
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
