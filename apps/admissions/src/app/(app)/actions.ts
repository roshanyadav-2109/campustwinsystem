"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { getCtx, ORG_COOKIE } from "@/lib/context";
import { friendly } from "@/lib/format";
import { loose } from "@/lib/loose";
import { SESSION_COOKIE, sessionsOf } from "@/lib/session";
import type { ActionResult } from "@/components/action-form";

// Package A's shell action. Actions never call redirect() (it hangs on Workers); they return { go } and the browser navigates.
export async function switchOrg(_: ActionResult, form: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = String(form.get("org") ?? "").trim();
  if (!ctx.orgs.some((o) => o.id === id)) return { error: "You cannot open that institution." };
  (await cookies()).set(ORG_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { go: "/home" };
}

/** Look at another admission session; 0 = the running one. Anyone in the office may (what they see inside it stays the same as their role). */
export async function showSession(id: number): Promise<void> {
  const ctx = await getCtx(), jar = await cookies();
  if (!ctx.isOffice || !Number.isInteger(id) || id < 0) return;
  if (id === 0) jar.delete(SESSION_COOKIE);
  else if ((await sessionsOf(ctx)).some((s) => s.id === id)) jar.set(SESSION_COOKIE, String(id), { httpOnly: true, sameSite: "lax", secure: true, path: "/" });
  revalidatePath("/", "layout");
}

/** The main admissions account asks us to switch an AI feature on, or to add money to the wallet. Nothing is charged here. */
export async function askAi(_: ActionResult, form: FormData): Promise<ActionResult> {
  const ctx = await getCtx(), feature = String(form.get("feature") ?? "") || null, rupees = Number(form.get("rupees"));
  if (!ctx.isHead) return { error: "This feature is not available for your institution." };
  if (!Number.isInteger(rupees) || rupees < 100 || rupees > 1_000_000) return { error: "Enter an amount from ₹100 to ₹10,00,000." };
  const db = loose(ctx.db);
  // the feature first: it waits for this money and switches on by itself when it is added (1169)
  if (feature) { const { error } = await db.rpc("ai_ask", { p_org: ctx.org.id, p_feature: feature, p_rupees: null }); if (error) return { error: friendly(error.message) }; }
  const { error } = await db.rpc("ai_ask", { p_org: ctx.org.id, p_feature: null, p_rupees: rupees });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: `Recharge of ₹${rupees.toLocaleString("en-IN")} requested.` };
}

/** On or off for one AI feature. The database checks the role and that there is money in the wallet. */
export async function toggleAi(feature: string, on: boolean): Promise<ActionResult> {
  const ctx = await getCtx();
  if (!ctx.isHead) return { error: "This feature is not available for your institution." };
  const { error } = await loose(ctx.db).rpc("ai_toggle", { p_org: ctx.org.id, p_feature: String(feature), p_on: on === true });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/", "layout");
  return { ok: on ? "Switched on." : "Switched off." };
}
