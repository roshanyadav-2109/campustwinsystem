"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
// Group settings actions (0880). The database checks the person (head office admin in this product) on every call.
import { revalidatePath } from "next/cache";
import { getOpsCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

const PRODUCT = "ops";
async function caller(): Promise<{ db: any; org: string | null }> {
  const { db } = await getOpsCtx();
  return { db, org: null };   // the database uses the current campus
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

// One row: the HR, Desk and Operations links of one campus, saved one after the other.
export async function saveLinks(_: ActionResult, f: FormData): Promise<ActionResult> {
  const g = gid(f), m = s(f, "member");
  if (!g || !UUID.test(m)) return { error: "Unknown campus." };
  const fors = f.getAll("for").map(String).filter((p) => p === "hr" || p === "desk" || p === "ops");
  for (const p of fors) {
    const r = await call("group_link_set", { p_group: g, p_member: m, p_for: p, p_target: s(f, `t_${p}`) });
    if (r.error) return { error: r.error };
  }
  revalidatePath(back(f));
  return { ok: "Links saved." };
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
