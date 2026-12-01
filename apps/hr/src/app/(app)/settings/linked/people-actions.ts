"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// People links (0570-0576), HR side. The database checks the person (HR admins; settings: owner or HR head) and audits.
const FAIL = "That did not work. Please try again.";

export async function staffAct(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const action = String(f.get("action") ?? "");
  const args: Record<string, string> = {};
  for (const k of ["offer", "employee", "link"]) { const v = f.get(k); if (v) args[k] = String(v); }
  const { data, error } = await (db as any).schema("public").rpc("link_staff_act", { p_product: "hr", p_org: org.id, p_action: action, p_args: args });
  if (error) return { error: FAIL };
  revalidatePath("/settings/linked/staff");
  if (action === "match" || action === "offer_all") return { ok: data ? String(data) : "Done" };
  if (data) return { error: String(data) };
  return { ok: "Done" };
}

// Which HR holiday calendar the holiday links copy (both links take the same choice). Keeps each link's on/off.
export async function saveHolidayCalendar(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const cal = String(f.get("calendar") ?? "");
  const keys = String(f.get("keys") ?? "").split(",").filter(Boolean);
  const settings = /^[0-9]+$/.test(cal) ? { calendar_id: Number(cal) } : { calendar: "default" };
  for (const key of keys) {
    const { data, error } = await (db as any).schema("public").rpc("link_set", { p_product: "hr", p_org: org.id, p_key: key, p_enabled: true, p_settings: settings });
    if (error) return { error: FAIL };
    if (data) return { error: String(data) };
  }
  revalidatePath("/settings/linked");
  return { ok: "Saved" };
}

export async function syncPeople(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const key = String(f.get("key") ?? "");
  const { data, error } = await (db as any).schema("public").rpc("link_people_sync", { p_product: "hr", p_key: key, p_org: org.id });
  if (error) return { error: FAIL };
  if (data) return { error: String(data) };
  return { ok: "Started. Records arrive in the other product within a few minutes." };
}
