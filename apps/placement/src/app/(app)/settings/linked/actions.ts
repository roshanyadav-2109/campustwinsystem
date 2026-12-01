"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import type { ActionResult } from "@/components/action-form";

// The database checks the person (institution admin / head only) and records every change (0563).
export async function setLink(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const key = String(f.get("key") ?? "");
  const on = f.get("on") === "1";
  const { data, error } = await (db as any).schema("public").rpc("link_set", { p_product: "placement", p_org: org.id, p_key: key, p_enabled: on });
  if (error) return { error: "That did not work. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath("/settings/linked");
  return { ok: on ? "Link switched on" : "Link switched off" };
}

export async function attachAccount(_: ActionResult, f: FormData): Promise<ActionResult> {
  const { db, org } = await getCtx();
  const account = String(f.get("account") ?? "");
  const { data, error } = await (db as any).schema("public").rpc("link_attach", { p_product: "placement", p_org: org.id, p_account: account });
  if (error) return { error: "That did not work. Please try again." };
  if (data) return { error: String(data) };
  revalidatePath("/settings/linked");
  return { ok: "Joined. This organisation is now part of that account." };
}
