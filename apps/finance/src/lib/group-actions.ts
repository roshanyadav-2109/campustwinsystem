"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
// Group settings actions (0880). The database checks the person (head office admin in this product) on every call.
import { revalidatePath } from "next/cache";
import { getItCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

const PRODUCT = "finance";
async function caller(): Promise<{ db: any; org: string | null }> {
  const { db, org } = await getItCtx();   // the IT coordinator proposes campus links too (0970); the database decides
  return { db, org: org.id };
}

// ---- the same below in every app ----
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (f: FormData) => { const b = s(f, "back"); return b.startsWith("/") && !b.startsWith("//") ? b.split("?")[0] : "/"; };
const gid = (f: FormData) => { const n = Number(s(f, "group_id")); return Number.isSafeInteger(n) && n > 0 ? n : null; };

async function call(fn: string, args: Record<string, unknown>): Promise<{ error?: string; data?: any }> {
  const { db, org } = await caller();
  const { data, error } = await db.schema("public").rpc(fn, { p_product: PRODUCT, p_org: org, ...args });
  if (error) return { error: "That did not work. Please try again." };
  if (data?.error) return { error: String(data.error) };
  return { data };
}

export async function newGroup(_: ActionResult, f: FormData): Promise<ActionResult> {
  const name = s(f, "name");
  if (!name) return { error: "Give the group a name." };
  const r = await call("group_new", { p_name: name });
  if (r.error) return { error: r.error };
  revalidatePath(back(f));
  return { ok: "Group created.", go: `${back(f)}?g=${r.data?.id}` };
}

export async function addCampus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const g = gid(f), m = s(f, "member");
  if (!g || !UUID.test(m)) return { error: "Choose the campus to add." };
  const r = await call("group_member_add", { p_group: g, p_member: m, p_label: s(f, "label") || null });
  if (r.error) return { error: r.error };
  revalidatePath(back(f));
  return { ok: "Campus added." };
}

export async function removeCampus(_: ActionResult, f: FormData): Promise<ActionResult> {
  const g = gid(f), m = s(f, "member");
  if (!g || !UUID.test(m)) return { error: "Unknown campus." };
  const r = await call("group_member_remove", { p_group: g, p_member: m });
  if (r.error) return { error: r.error };
  revalidatePath(back(f));
  return { ok: "Campus removed from the group." };
}

// One row: the HR, Desk and Operations links of a member that is no campus; only the changed ones are saved.
export async function saveLinks(_: ActionResult, f: FormData): Promise<ActionResult> {
  const g = gid(f), m = s(f, "member");
  if (!g || !UUID.test(m)) return { error: "Unknown campus." };
  const fors = f.getAll("for").map(String).filter((p) => (p === "hr" || p === "desk" || p === "ops") && s(f, `t_${p}`) !== s(f, `o_${p}`));
  if (!fors.length) return { ok: "Nothing changed." };
  let sent = false;
  for (const p of fors) {
    const r = await call("group_link_set", { p_group: g, p_member: m, p_for: p, p_target: s(f, `t_${p}`) });
    if (r.error) return { error: r.error };
    if (r.data?.pending) sent = true;
  }
  revalidatePath(back(f));
  return { ok: sent ? "Sent to the main admin for approval." : "Links saved." };
}

export async function giveAccess(_: ActionResult, f: FormData): Promise<ActionResult> {
  const g = gid(f), email = s(f, "email");
  if (!g || !email) return { error: "Enter the person's email." };
  const r = await call("group_role_set", { p_group: g, p_email: email, p_role: s(f, "role") === "head" ? "head" : "viewer" });
  if (r.error) return { error: r.error };
  revalidatePath(back(f));
  return { ok: "Access given." };
}

export async function removeAccess(_: ActionResult, f: FormData): Promise<ActionResult> {
  const g = gid(f), u = s(f, "user_id");
  if (!g || !UUID.test(u)) return { error: "Unknown person." };
  const r = await call("group_role_remove", { p_group: g, p_user: u });
  if (r.error) return { error: r.error };
  revalidatePath(back(f));
  return { ok: "Access removed." };
}

// Campus links (0881): one campus row; only the lists the person changed are saved (a suggestion is never saved unpicked).
export async function saveCampusLinks(_: ActionResult, f: FormData): Promise<ActionResult> {
  const school = Number(s(f, "school"));
  if (!Number.isSafeInteger(school) || school <= 0) return { error: "Unknown campus." };
  const changed = ["hr", "desk", "alumni", "placement", "finance"].filter((p) => f.has(`t_${p}`) && s(f, `t_${p}`) !== s(f, `o_${p}`));
  if (!changed.length) return { ok: "Nothing changed." };
  let sent = false;
  for (const p of changed) {
    const r = await call("campus_link_set", { p_school: school, p_for: p, p_target: s(f, `t_${p}`) });
    if (r.error) return { error: r.error };
    if (r.data?.pending) sent = true;
  }
  revalidatePath(back(f));
  return { ok: sent ? "Sent to the main admin for approval." : "Campus links saved." };
}

// The main admin approves or rejects a proposed link (0882); the database checks who is asking.
export async function decideLinkRequest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const id = Number(s(f, "request"));
  if (!Number.isSafeInteger(id) || id <= 0) return { error: "Unknown request." };
  const approve = s(f, "approve") === "1";
  const r = await call("campus_link_decide", { p_request: id, p_approve: approve });
  if (r.error) return { error: r.error };
  revalidatePath(back(f));
  return { ok: approve ? "Approved." : "Rejected." };
}

// Main admin (0883): only the main admin hands over or adds or removes co-admins (0992); the database checks.
export async function handOverMainAdmin(_: ActionResult, f: FormData): Promise<ActionResult> {
  const u = s(f, "user");
  if (!UUID.test(u)) return { error: "Choose the new main admin." };
  const r = await call("account_admin_handover", { p_user: u });
  if (r.error) return { error: r.error };
  revalidatePath(back(f));
  return { ok: "Main admin handed over." };
}

export async function addCoAdmin(_: ActionResult, f: FormData): Promise<ActionResult> {
  const e = s(f, "email");
  if (!e) return { error: "Enter the co-admin's email." };
  const r = await call("account_co_admin_add", { p_email: e });
  if (r.error) return { error: r.error };
  revalidatePath(back(f));
  return { ok: "Co-admin added." };
}

export async function removeCoAdmin(_: ActionResult, f: FormData): Promise<ActionResult> {
  const u = s(f, "user");
  if (!UUID.test(u)) return { error: "Choose the co-admin." };
  const r = await call("account_co_admin_remove", { p_user: u });
  if (r.error) return { error: r.error };
  revalidatePath(back(f));
  return { ok: "Co-admin removed." };
}
